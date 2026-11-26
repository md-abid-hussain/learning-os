import { PackSchema } from "@learning-os/schema";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { mergeOutline, type Unit } from "./index";
import { assignStableIds, canonicalJson, hash53, normalizeText, shortHash, sha256Hex, similarity, slug, uniqueId } from "./ids";
import { numbersMatch, parseNumber } from "./numeric";
import { runPool } from "./pool";

const unit = (sourceId: string, n: number, pages = true): Unit => ({ id: `${sourceId}-u${n}`, sourceId, label: `part ${n}`, bytes: 10, ...(pages ? { pageFrom: n, pageTo: n } : {}) });
const concept = (title: string, prerequisites: string[] = [], sourceRefs: { sourceId: string; page?: number }[] = []) => ({ title, summary: `${title}.`, prerequisites, sourceRefs });
const merge = (batches: ReturnType<typeof concept>[][], over: Partial<Parameters<typeof mergeOutline>[0]> = {}) =>
  mergeOutline({
    batches: batches.map((concepts, batchIndex) => ({ batchIndex, concepts })),
    units: [unit("s", 1), unit("s", 2), unit("s", 3)],
    batchUnits: batches.map(() => ["s-u1", "s-u2", "s-u3"]),
    maxConcepts: 40,
    ...over,
  });

describe("mergeOutline", () => {
  it("assigns ids from titles, resolves prerequisites to ids, and orders by prerequisites", () => {
    const { concepts, flags } = merge([[concept("Advanced topic", ["Basics"]), concept("Basics")]]);
    expect(concepts.map((c) => c.id)).toEqual(["basics", "advanced-topic"]);
    expect(concepts[1]?.prerequisiteIds).toEqual(["basics"]);
    expect(flags).toEqual([]);
  });

  it("merges the same concept found in two requests and keeps both sets of references", () => {
    const { concepts } = merge([[concept("Osmosis", [], [{ sourceId: "s", page: 1 }])], [concept("osmosis", ["Diffusion"], [{ sourceId: "s", page: 3 }]), concept("Diffusion")]]);
    expect(concepts.map((c) => c.title)).toEqual(["Diffusion", "Osmosis"]);
    const osmosis = concepts.find((c) => c.id === "osmosis")!;
    expect(osmosis.sourceRefs).toEqual([{ sourceId: "s", page: 1 }, { sourceId: "s", page: 3 }]);
    expect(osmosis.prerequisiteIds).toEqual(["diffusion"]);
    expect(osmosis.unitIds).toEqual(["s-u1", "s-u3"]);
  });

  it("drops a prerequisite that is not in the outline, with an info flag, and ignores a concept being its own", () => {
    const { concepts, flags } = merge([[concept("A", ["Ghost", "A"])]]);
    expect(concepts[0]?.prerequisiteIds).toEqual([]);
    expect(flags).toEqual([expect.objectContaining({ code: "prerequisite-dropped", severity: "info", targetId: "a" })]);
  });

  it("breaks a prerequisite loop and says which link was removed", () => {
    const { concepts, flags } = merge([[concept("A", ["B"]), concept("B", ["C"]), concept("C", ["A"])]]);
    const edges = concepts.flatMap((c) => c.prerequisiteIds.map((p) => `${c.id}->${p}`));
    expect(edges).toHaveLength(2);
    expect(flags.filter((f) => f.code === "prerequisite-cycle")).toHaveLength(1);
    // The order puts every concept after its prerequisites.
    const position = new Map(concepts.map((c, i) => [c.id, i]));
    for (const c of concepts) for (const p of c.prerequisiteIds) expect(position.get(p)!).toBeLessThan(position.get(c.id)!);
  });

  it("keeps to the limit and flags what was left out", () => {
    const { concepts, flags } = merge([[concept("One"), concept("Two"), concept("Three")]], { maxConcepts: 2 });
    expect(concepts.map((c) => c.title)).toEqual(["One", "Two"]);
    expect(flags[0]).toMatchObject({ code: "outline-truncated", detail: { found: 3, kept: 2, leftOut: ["Three"] } });
  });

  it("sends a concept the pages it cites, or else the whole request's material", () => {
    const { concepts } = merge([[concept("Cited", [], [{ sourceId: "s", page: 2 }]), concept("Uncited"), concept("Wrong source", [], [{ sourceId: "nope", page: 1 }])]]);
    expect(concepts.find((c) => c.id === "cited")?.unitIds).toEqual(["s-u2"]);
    expect(concepts.find((c) => c.id === "uncited")?.unitIds).toEqual(["s-u1", "s-u2", "s-u3"]);
    // A reference to a source that does not exist is dropped.
    expect(concepts.find((c) => c.id === "wrong-source")?.sourceRefs).toEqual([]);
  });

  it("reuses ids from the previous build", () => {
    const previous = { packId: "p", concepts: [{ id: "old-id", title: "Stroke volume" }], questions: [] };
    const { concepts } = merge([[concept("Stroke volume"), concept("New idea")]], { previous });
    expect(concepts.map((c) => c.id)).toEqual(["old-id", "new-idea"]);
  });

  it("two concepts that slug the same get different ids", () => {
    const { concepts } = merge([[concept("Rate!"), concept("Rate?")]]);
    // Different titles that normalise the same are merged; titles that only slug the same are kept apart.
    expect(new Set(concepts.map((c) => c.id)).size).toBe(concepts.length);
  });

  it("property: ids are unique and valid, prerequisites form no loop, and order respects them", () => {
    const title = fc.stringMatching(/^[A-Za-z][A-Za-z ]{0,18}$/);
    fc.assert(
      fc.property(fc.array(fc.tuple(title, fc.array(title, { maxLength: 3 })), { minLength: 1, maxLength: 12 }), (raw) => {
        const { concepts } = merge([raw.map(([t, p]) => concept(t, p))]);
        const ids = concepts.map((c) => c.id);
        expect(new Set(ids).size).toBe(ids.length);
        for (const id of ids) expect(id).toMatch(/^[a-z0-9][a-z0-9_-]{0,63}$/);
        const position = new Map(ids.map((id, i) => [id, i]));
        for (const c of concepts) {
          for (const p of c.prerequisiteIds) {
            expect(position.has(p)).toBe(true);
            expect(position.get(p)!).toBeLessThan(position.get(c.id)!);
          }
        }
        // The whole thing is a pack-schema-shaped graph: no duplicate ids, no unknown links.
        const pack = { schemaVersion: 1, id: "p", title: "t", subjectProfile: "x", level: "l", language: "en", concepts: concepts.map((c) => ({ id: c.id, title: c.title, summary: c.summary, prerequisites: c.prerequisiteIds, explanations: { simple: "a", standard: "b", deep: "c" }, sourceRefs: [] })) };
        expect(PackSchema.safeParse(pack).success).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  it("property: the same input always gives the same output", () => {
    const title = fc.stringMatching(/^[A-Za-z][A-Za-z ]{0,18}$/);
    fc.assert(
      fc.property(fc.array(fc.tuple(title, fc.array(title, { maxLength: 3 })), { minLength: 1, maxLength: 10 }), (raw) => {
        const input = [raw.map(([t, p]) => concept(t, p))];
        expect(merge(input)).toEqual(merge(input));
      }),
    );
  });
});

describe("ids", () => {
  it("slug makes valid ids, including for scripts without Latin letters and empty input", () => {
    expect(slug("Cardiac output & its regulation!")).toBe("cardiac-output-its-regulation");
    expect(slug("Été à Zürich")).toBe("ete-a-zurich");
    expect(slug("心臓の働き")).toMatch(/^item-[0-9a-z]{8}$/);
    expect(slug("   ")).toBe("item");
    expect(slug("x".repeat(100))).toHaveLength(48);
    fc.assert(
      fc.property(fc.string(), (s) => {
        expect(slug(s)).toMatch(/^[a-z0-9][a-z0-9_-]{0,63}$/);
      }),
    );
  });

  it("uniqueId adds a counter until free", () => {
    const taken = new Set(["a", "a-2"]);
    expect(uniqueId("a", taken)).toBe("a-3");
    expect(taken.has("a-3")).toBe(true);
  });

  it("hashes are stable, short and spread", () => {
    expect(shortHash("hello")).toBe(shortHash("hello"));
    expect(shortHash("hello")).toHaveLength(8);
    expect(shortHash("hello")).not.toBe(shortHash("hellp"));
    expect(hash53("a", 1)).not.toBe(hash53("a", 2));
  });

  it("canonicalJson ignores key order, and the checksum follows", async () => {
    expect(canonicalJson({ b: 1, a: { d: 1, c: [2, { y: 1, x: 2 }] } })).toBe(canonicalJson({ a: { c: [2, { x: 2, y: 1 }], d: 1 }, b: 1 }));
    expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("similarity and normalisation", () => {
    expect(normalizeText("Été, à Zürich!")).toBe("ete a zurich");
    expect(similarity("Stroke volume", "The stroke volume")).toBeCloseTo(2 / 3);
    expect(similarity("", "a")).toBe(0);
  });

  it("assignStableIds property: matches are one to one, ids are unique, and the order of the old list does not matter", () => {
    const word = fc.stringMatching(/^[a-z]{3,8}$/);
    fc.assert(
      fc.property(fc.array(fc.array(word, { minLength: 1, maxLength: 3 }).map((w) => w.join(" ")), { minLength: 1, maxLength: 8 }), (titles) => {
        const unique = [...new Set(titles)];
        const previous = unique.map((t, i) => ({ id: `old-${i}`, text: t }));
        const forward = assignStableIds(unique, (t) => t, previous, (t) => slug(t));
        const backward = assignStableIds(unique, (t) => t, [...previous].reverse(), (t) => slug(t));
        expect(forward).toEqual(backward);
        expect(forward).toEqual(unique.map((_, i) => `old-${i}`));
        // With nothing to match, ids come fresh and stay unique.
        const fresh = assignStableIds(unique, (t) => t, [], (t) => slug(t));
        expect(new Set(fresh).size).toBe(fresh.length);
      }),
    );
  });
});

describe("parseNumber and numbersMatch", () => {
  it.each([
    ["12", 12],
    ["3.5 m/s", 3.5],
    ["−4", -4],
    ["1,200 mL/min", 1200],
    ["1,234,567.5", 1234567.5],
    ["3,5", 3.5],
    ["0,25 kg", 0.25],
    ["6.02e23", 6.02e23],
    ["3 × 10^8 m/s", 3e8],
    ["2.5x10^-3", 2.5e-3],
    ["1/2", 0.5],
    ["about 7 apples", 7],
  ])("reads %j as %d", (text, expected) => {
    expect(parseNumber(text)).toBeCloseTo(expected, 10);
  });

  it("returns undefined when there is no number or the fraction divides by zero", () => {
    expect(parseNumber("none")).toBeUndefined();
    expect(parseNumber("")).toBeUndefined();
    expect(parseNumber("1/0")).toBeUndefined();
  });

  it("compares within a relative tolerance", () => {
    expect(numbersMatch(100, 100.05, 1e-3)).toBe(true);
    expect(numbersMatch(100, 101, 1e-3)).toBe(false);
    expect(numbersMatch(0, 1e-12, 1e-3)).toBe(true);
    expect(numbersMatch(0, 0.01, 1e-3)).toBe(false);
    expect(numbersMatch(5, 5, 0)).toBe(true);
  });
});

describe("runPool", () => {
  it("never runs more than the limit at once, and visits every item once", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: 6 }), fc.integer({ min: 0, max: 20 }), async (limit, count) => {
        let inFlight = 0;
        let peak = 0;
        const seen: number[] = [];
        await runPool(Array.from({ length: count }, (_, i) => i), limit, async (i) => {
          inFlight += 1;
          peak = Math.max(peak, inFlight);
          await new Promise((r) => setTimeout(r, 0));
          seen.push(i);
          inFlight -= 1;
        });
        expect(peak).toBeLessThanOrEqual(limit);
        expect(seen.sort((a, b) => a - b)).toEqual(Array.from({ length: count }, (_, i) => i));
      }),
      { numRuns: 30 },
    );
  });

  it("stops starting new work after an error, waits for the running ones, then rethrows the first error", async () => {
    const started: number[] = [];
    const finished: number[] = [];
    const error = await runPool([1, 2, 3, 4, 5, 6], 2, async (n) => {
      started.push(n);
      await new Promise((r) => setTimeout(r, n === 1 ? 0 : 5));
      if (n === 1) throw new Error("first");
      finished.push(n);
    }).catch((e: unknown) => e);
    expect(error).toMatchObject({ message: "first" });
    expect(started).toEqual([1, 2]);
    expect(finished).toEqual([2]);
  });
});
