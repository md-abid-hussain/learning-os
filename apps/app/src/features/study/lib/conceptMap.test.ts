import fc from "fast-check";
import { PackSchema, type Concept } from "@learning-os/schema";
import { describe, expect, it } from "vitest";
import sample from "./fixtures/sample-math-8.json";
import { citationsFor, depths, lastPractisedNote, layoutMap, links, NODE_H, NODE_W, prerequisiteOrder, wrapTitle } from "./conceptMap";
import { conceptRows } from "./overview";
import { event, stateFrom } from "./testing";

const pack = PackSchema.parse(sample);
const NOW = 1_700_000_000_000;
const DAY = 86_400_000;
const rowsOf = (concepts: Concept[], events = [] as Parameters<typeof stateFrom>[0]) => conceptRows({ ...pack, concepts }, stateFrom(events), NOW);

const concept = (id: string, prerequisites: string[] = [], sourceRefs: Concept["sourceRefs"] = []): Concept => ({
  id,
  title: `Concept ${id}`,
  summary: "s",
  prerequisites,
  explanations: { simple: "a", standard: "b", deep: "c" },
  sourceRefs,
});

describe("depths and order", () => {
  it("puts a concept one column right of its deepest prerequisite", () => {
    const d = depths([concept("a"), concept("b", ["a"]), concept("c", ["a", "b"]), concept("d")]);
    expect([...d]).toEqual([["a", 0], ["b", 1], ["c", 2], ["d", 0]]);
  });

  it("lists a concept after everything it builds on, otherwise in the pack's order", () => {
    const order = prerequisiteOrder([concept("c", ["a"]), concept("a"), concept("b")]).map((c) => c.id);
    expect(order).toEqual(["a", "c", "b"]);
  });

  it("survives a loop in the pack's own data: every concept is still drawn and listed once", () => {
    const loop = [concept("a", ["b"]), concept("b", ["a"]), concept("c", ["c", "ghost"])];
    expect(prerequisiteOrder(loop).map((c) => c.id).sort()).toEqual(["a", "b", "c"]);
    const layout = layoutMap(rowsOf(loop));
    expect(layout.nodes.map((n) => n.id).sort()).toEqual(["a", "b", "c"]);
    // A concept is never its own prerequisite, and a prerequisite that is not in the pack draws no line.
    expect(layout.edges.some((e) => e.from === "c" || e.from === "ghost")).toBe(false);
  });

  it("links a concept to what it builds on and what leads from it", () => {
    const all = [concept("a"), concept("b", ["a"]), concept("c", ["a"])];
    expect(links(all, "a")).toMatchObject({ buildsOn: [], leadsTo: [{ id: "b" }, { id: "c" }] });
    expect(links(all, "b")).toMatchObject({ buildsOn: [{ id: "a" }], leadsTo: [] });
  });
});

describe("layoutMap", () => {
  it("draws the sample pack with every concept once and its mastery level on the node", () => {
    const rows = conceptRows(pack, stateFrom([event({ type: "explained", conceptId: "variables-expressions", ts: NOW - DAY })]), NOW);
    const layout = layoutMap(rows);
    expect(layout.nodes).toHaveLength(pack.concepts.length);
    for (const row of rows) expect(layout.nodes.find((n) => n.id === row.concept.id)!.level).toBe(row.mastery.level);
    expect(layout.edges.length).toBe(pack.concepts.reduce((n, c) => n + c.prerequisites.length, 0));
  });

  it("is deterministic", () => {
    const rows = conceptRows(pack, stateFrom([]), NOW);
    expect(layoutMap(rows)).toEqual(layoutMap(rows));
  });

  // A pack is any directed acyclic graph the builder produced: each concept may build on any earlier ones.
  const packs = fc
    .integer({ min: 1, max: 14 })
    .chain((n) => fc.tuple(...Array.from({ length: n }, (_, i) => fc.subarray(Array.from({ length: i }, (_, j) => `c${j}`), { maxLength: Math.min(4, i) }))))
    .map((pres) => pres.map((p, i) => concept(`c${i}`, p)));

  it("property: no two nodes overlap, every line runs left to right, and everything fits the canvas", () => {
    fc.assert(
      fc.property(packs, (concepts) => {
        const layout = layoutMap(rowsOf(concepts));
        expect(layout.nodes).toHaveLength(concepts.length);
        for (const a of layout.nodes) {
          expect(a.x + NODE_W).toBeLessThanOrEqual(layout.width);
          expect(a.y + NODE_H).toBeLessThanOrEqual(layout.height);
          for (const b of layout.nodes) {
            if (a === b) continue;
            const apart = a.x + NODE_W <= b.x || b.x + NODE_W <= a.x || a.y + NODE_H <= b.y || b.y + NODE_H <= a.y;
            expect(apart).toBe(true);
          }
        }
        const at = new Map(layout.nodes.map((n) => [n.id, n]));
        for (const e of layout.edges) expect(at.get(e.from)!.depth).toBeLessThan(at.get(e.to)!.depth);
      }),
      { numRuns: 80 },
    );
  });

  it("property: the list order never puts a concept before one it builds on", () => {
    fc.assert(
      fc.property(packs, (concepts) => {
        const order = prerequisiteOrder(concepts).map((c) => c.id);
        expect(order.slice().sort()).toEqual(concepts.map((c) => c.id).sort());
        for (const c of concepts) for (const p of c.prerequisites) expect(order.indexOf(p)).toBeLessThan(order.indexOf(c.id));
      }),
      { numRuns: 80 },
    );
  });
});

describe("wrapTitle", () => {
  it("fits a title on one or two lines and marks anything cut", () => {
    expect(wrapTitle("Preload")).toEqual(["Preload"]);
    expect(wrapTitle("Solving two-step equations")).toEqual(["Solving two-step", "equations"]);
    const [, second] = wrapTitle("Variables on both sides of an equation with fractions");
    expect(second!.endsWith("…")).toBe(true);
    expect(wrapTitle("Pneumonoultramicroscopicsilicovolcanoconiosis")[0]!.endsWith("…")).toBe(true);
  });
});

describe("lastPractisedNote", () => {
  it("says so plainly when nothing was studied, and names the weekday for this week", () => {
    expect(lastPractisedNote(null, NOW)).toBe("Not studied yet");
    expect(lastPractisedNote(NOW - 2 * DAY, NOW, "en-GB")).toMatch(/^Last practised (Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)$/);
    expect(lastPractisedNote(NOW - 30 * DAY, NOW, "en-GB")).toMatch(/^Last practised \d{1,2} [A-Z][a-z]+$/);
  });

  it("follows the locale it is given and keeps the sentence readable", () => {
    expect(lastPractisedNote(NOW - 30 * DAY, NOW, "en-US")).toMatch(/^Last practised [A-Z][a-z]+ \d{1,2}$/);
    expect(lastPractisedNote(NOW - 2 * DAY, NOW, "fr")).toMatch(/^Last practised \p{L}+$/u);
  });
});

describe("citationsFor", () => {
  const cited = [concept("a", [], [{ sourceId: "s1", page: 12 }, { sourceId: "s1", page: 12 }]), concept("b", [], [{ sourceId: "s2" }, { sourceId: "s2", page: 3 }]), concept("c")];

  it("lists each cited place once, numbering sources when the pack uses more than one", () => {
    expect(citationsFor({ concepts: cited }, cited[0]!)).toEqual([{ label: "Source 1, p. 12", name: "Source: source 1, page 12" }]);
    expect(citationsFor({ concepts: cited }, cited[1]!).map((c) => c.label)).toEqual(["Source 2", "Source 2, p. 3"]);
  });
  it("names just the page when there is one source, and nothing when the pack has none", () => {
    const one = [concept("a", [], [{ sourceId: "only", page: 4 }])];
    expect(citationsFor({ concepts: one }, one[0]!)).toEqual([{ label: "p. 4", name: "Source: page 4" }]);
    expect(citationsFor({ concepts: cited }, cited[2]!)).toEqual([]);
  });
});
