import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  BLOCK_CAPS,
  CourseSchema,
  FlowBlockSchema,
  JOB_STATES,
  JobSchema,
  MAX_BLOCKS_PER_MESSAGE,
  MessageSchema,
  PackSchema,
  PlotBlockSchema,
  SourceSchema,
  SIM_SPECS,
  SimBlockSchema,
  ThreadSchema,
  VisualBlockSchema,
  VisualEnvelopeSchema,
  canTransition,
  checkExprOverDomain,
  evalExpr,
  findCycle,
  parseExpr,
  parseVisualEnvelope,
  verifyCitations,
  visualEnvelopeJsonSchema,
  type VisualBlock,
} from "./index";

const node = (id: string) => ({ id, label: id });
const flow = (nodes: string[], edges: [string, string][], layout: "dag" | "tree" | "radial" = "dag") => ({
  type: "flow" as const,
  layout,
  nodes: nodes.map(node),
  edges: edges.map(([from, to]) => ({ from, to })),
});

describe("flow blocks", () => {
  it("accepts a small dag and fills defaults", () => {
    const r = FlowBlockSchema.parse(flow(["a", "b", "c"], [["a", "b"], ["b", "c"]]));
    expect(r.nodes[0]!.kind).toBe("step");
  });

  it("rejects a cycle in a dag or tree but not in a radial map", () => {
    const cyc: [string, string][] = [["a", "b"], ["b", "c"], ["c", "a"]];
    expect(FlowBlockSchema.safeParse(flow(["a", "b", "c"], cyc)).success).toBe(false);
    expect(FlowBlockSchema.safeParse(flow(["a", "b", "c"], cyc, "tree")).success).toBe(false);
    expect(FlowBlockSchema.safeParse(flow(["a", "b", "c"], cyc, "radial")).success).toBe(true);
  });

  it("rejects dangling edges, duplicate ids and self loops", () => {
    expect(FlowBlockSchema.safeParse(flow(["a"], [["a", "zzz"]])).success).toBe(false);
    expect(FlowBlockSchema.safeParse(flow(["a", "a"], [])).success).toBe(false);
    expect(FlowBlockSchema.safeParse(flow(["a"], [["a", "a"]])).success).toBe(false);
  });

  it("enforces the node and edge caps", () => {
    const ids = Array.from({ length: BLOCK_CAPS.flowNodes + 1 }, (_, i) => `n${i}`);
    expect(FlowBlockSchema.safeParse(flow(ids, [])).success).toBe(false);
    expect(FlowBlockSchema.safeParse(flow(ids.slice(0, 60), [])).success).toBe(true);
    const edges: [string, string][] = Array.from({ length: BLOCK_CAPS.flowEdges + 1 }, (_, i) => [`n${i % 30}`, `n${30 + (i % 30)}`]);
    expect(FlowBlockSchema.safeParse(flow(ids.slice(0, 60), edges)).success).toBe(false);
  });

  it("property: a graph whose edges all point forward in node order is accepted; adding a back edge makes it fail", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 25 }),
        fc.array(fc.tuple(fc.nat(), fc.nat()), { maxLength: 60 }),
        (n, pairs) => {
          const ids = Array.from({ length: n }, (_, i) => `n${i}`);
          const forward: [string, string][] = pairs
            .map(([a, b]) => [a % n, b % n] as const)
            .filter(([a, b]) => a < b)
            .map(([a, b]) => [ids[a]!, ids[b]!]);
          expect(FlowBlockSchema.safeParse(flow(ids, forward)).success).toBe(true);
          expect(findCycle(ids, forward.map(([from, to]) => ({ from, to })))).toBeNull();
          // a path n0 -> n1 plus the back edge n1 -> n0 is a cycle whatever else is there
          const withLoop: [string, string][] = [...forward, [ids[0]!, ids[1]!], [ids[1]!, ids[0]!]];
          expect(FlowBlockSchema.safeParse(flow(ids, withLoop)).success).toBe(false);
          expect(findCycle(ids, withLoop.map(([from, to]) => ({ from, to })))).not.toBeNull();
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe("expressions and plot blocks", () => {
  const plot = (expr: string, min = -5, max = 5) => ({ type: "plot", x: { min, max }, functions: [{ expr }] });

  it("evaluates with the usual precedence, implicit multiplication and constants", () => {
    const at = (s: string, x = 0) => evalExpr(parseExpr(s), x);
    expect(at("1+2*3")).toBe(7);
    expect(at("2^3^2")).toBe(512);
    expect(at("-2^2")).toBe(-4);
    expect(at("2x", 4)).toBe(8);
    expect(at("2(x+1)", 2)).toBe(6);
    expect(at("sin(pi/2)")).toBeCloseTo(1);
    expect(at("2e")).toBeCloseTo(2 * Math.E);
    expect(at("1.5e3")).toBe(1500);
    expect(at("x^2 - 4", 3)).toBe(5);
  });

  it("step() writes a function that changes at a point: a shear force and bending moment under a point load", () => {
    const at = (s: string, x: number) => evalExpr(parseExpr(s), x);
    expect(at("step(x - 2)", 1.99)).toBe(0);
    expect(at("step(x - 2)", 2)).toBe(1);
    // A 4 m beam with 20 kN at its middle: shear 10 then -10, moment rising to 20 kN·m at the load and back to 0 at the end.
    const shear = "10 - 20*step(x - 2)";
    const moment = "10*x - 20*(x - 2)*step(x - 2)";
    expect([at(shear, 1), at(shear, 3)]).toEqual([10, -10]);
    expect([at(moment, 0), at(moment, 2), at(moment, 4)]).toEqual([0, 20, 0]);
    expect(PlotBlockSchema.safeParse({ type: "plot", x: { min: 0, max: 4 }, functions: [{ expr: shear }, { expr: moment }] }).success).toBe(true);
  });

  it("accepts ordinary functions and rejects anything else", () => {
    for (const ok of ["x^2", "sin(x)", "abs(x)-1", "exp(-x^2)", "0.5*x+2"]) expect(PlotBlockSchema.safeParse(plot(ok)).success, ok).toBe(true);
    for (const bad of ["x +", "((x)", "foo(x)", "x; alert(1)", "constructor", "process.exit()", "x.y", "__proto__", "x[0]", "`x`", "eval(x)", "sin x", "1 2 )"]) {
      expect(PlotBlockSchema.safeParse(plot(bad)).success, bad).toBe(false);
    }
  });

  it("rejects expressions that are not finite over the domain", () => {
    expect(PlotBlockSchema.safeParse(plot("1/x")).success).toBe(false); // x = 0 is sampled
    expect(PlotBlockSchema.safeParse(plot("1/x", 1, 5)).success).toBe(true);
    expect(PlotBlockSchema.safeParse(plot("ln(x)", -1, 5)).success).toBe(false);
    expect(PlotBlockSchema.safeParse(plot("sqrt(x)", 0, 9)).success).toBe(true);
    expect(PlotBlockSchema.safeParse(plot("10^1000")).success).toBe(false);
    expect(checkExprOverDomain("tan(x)", 0, 3)).toMatchObject({ ok: true });
  });

  it("rejects an empty or inverted domain, too many functions and over-long expressions", () => {
    expect(PlotBlockSchema.safeParse(plot("x", 3, 3)).success).toBe(false);
    expect(PlotBlockSchema.safeParse(plot("x", 5, -5)).success).toBe(false);
    expect(PlotBlockSchema.safeParse({ ...plot("x"), functions: Array.from({ length: 7 }, () => ({ expr: "x" })) }).success).toBe(false);
    expect(PlotBlockSchema.safeParse(plot(`x${"+x".repeat(60)}`)).success).toBe(false);
  });

  it("rejects deeply nested input instead of overflowing the stack", () => {
    expect(PlotBlockSchema.safeParse(plot(`${"(".repeat(60)}x${")".repeat(60)}`)).success).toBe(false);
  });

  it("property: the parser never throws anything but a rejection, and never loops on arbitrary text", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 140 }), (s) => {
        const r = checkExprOverDomain(s, -3, 3);
        expect(typeof r.ok).toBe("boolean");
        const parsed = PlotBlockSchema.safeParse(plot(s));
        expect(parsed.success).toBe(r.ok && s.length > 0 && s.length <= 120);
      }),
      { numRuns: 300 },
    );
  });

  it("property: a polynomial printed as text evaluates to the same number as JavaScript", () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: -9, max: 9 }), { minLength: 1, maxLength: 5 }), fc.integer({ min: -20, max: 20 }), (coeffs, x) => {
        const text = coeffs.map((c, i) => `(${c})*x^${i}`).join("+");
        const expected = coeffs.reduce((sum, c, i) => sum + c * x ** i, 0);
        expect(evalExpr(parseExpr(text), x)).toBeCloseTo(expected, 6);
      }),
    );
  });
});

describe("other blocks", () => {
  const parse = (b: unknown) => VisualBlockSchema.safeParse(b);

  it("rejects markup and script URLs in any text field, but allows maths-like text", () => {
    expect(parse({ type: "callout", text: "<script>alert(1)</script>" }).success).toBe(false);
    expect(parse({ type: "callout", text: "see <b>this</b>" }).success).toBe(false);
    expect(parse({ type: "callout", text: "click javascript:alert(1)" }).success).toBe(false);
    expect(parse({ type: "callout", text: "if x < 5 and y > 3 then 2 < n" }).success).toBe(true);
    expect(parse({ type: "table", columns: ["a"], rows: [["<img src=x>"]] }).success).toBe(false);
  });

  it("rejects unknown types and extra keys", () => {
    expect(parse({ type: "iframe", src: "x" }).success).toBe(false);
    expect(parse({ type: "callout", text: "hi", onclick: "x" }).success).toBe(false);
    expect(parse({ type: "callout", text: "hi", html: "<b>" }).success).toBe(false);
  });

  it("checks table shape, quiz answers and chart rules", () => {
    expect(parse({ type: "table", columns: ["a", "b"], rows: [["1"]] }).success).toBe(false);
    expect(parse({ type: "table", columns: ["a", "b"], rows: [["1", "2"]] }).success).toBe(true);
    expect(parse({ type: "quiz", questions: [{ stem: "q", choices: ["a", "b"], answer: 2 }] }).success).toBe(false);
    expect(parse({ type: "quiz", questions: [{ stem: "q", choices: ["a", "b"], answer: 1 }] }).success).toBe(true);
    expect(parse({ type: "chart", kind: "line", series: [{ name: "s", points: [{ x: "a", y: 1 }] }] }).success).toBe(false);
    expect(parse({ type: "chart", kind: "bar", series: [{ name: "s", points: [{ x: "a", y: 1 }] }] }).success).toBe(true);
    expect(parse({ type: "chart", kind: "bar", series: [{ name: "s", points: [{ x: "a", y: Number.NaN }] }] }).success).toBe(false);
    expect(parse({ type: "chart", kind: "line", series: [{ name: "s", points: Array.from({ length: 201 }, (_, i) => ({ x: i, y: i })) }] }).success).toBe(false);
  });

  it("checks code, mermaid, math and geometry rules", () => {
    expect(parse({ type: "code", language: "python", source: "print(1)", runnable: true }).success).toBe(true);
    expect(parse({ type: "code", language: "c", source: "int main(){}", runnable: true }).success).toBe(false);
    expect(parse({ type: "code", language: "python", source: "x=1\n".repeat(201) }).success).toBe(false);
    expect(parse({ type: "code", language: "python", source: "x=1", highlight: [2] }).success).toBe(false);
    expect(parse({ type: "code", language: "javascript", source: "if (a<b) {}" }).success).toBe(true);
    expect(parse({ type: "mermaid", source: "sequenceDiagram\nA->>B: hi" }).success).toBe(true);
    expect(parse({ type: "mermaid", source: "pie\n\"a\": 1" }).success).toBe(false);
    expect(parse({ type: "mermaid", source: "flowchart TD\nA-->B\nclick A href \"x\"" }).success).toBe(false);
    expect(parse({ type: "math", tex: "\\frac{a}{b} < c" }).success).toBe(true);
    expect(parse({ type: "math", tex: "\\href{javascript:alert(1)}{x}" }).success).toBe(false);
    const pts = [
      { shape: "point", id: "a", x: 0, y: 0 },
      { shape: "point", id: "b", x: 1, y: 0 },
      { shape: "point", id: "c", x: 0, y: 1 },
    ];
    expect(parse({ type: "geometry", objects: [...pts, { shape: "polygon", id: "t", points: ["a", "b", "c"] }] }).success).toBe(true);
    expect(parse({ type: "geometry", objects: [...pts, { shape: "segment", id: "s", from: "a", to: "zz" }] }).success).toBe(false);
  });

  it("keeps sims to the whitelist and their bounds", () => {
    expect(SimBlockSchema.safeParse({ type: "sim", sim: "projectile", params: { speed: 20, angle: 45 } }).success).toBe(true);
    expect(SimBlockSchema.safeParse({ type: "sim", sim: "projectile", params: { speed: 1e9 } }).success).toBe(false);
    expect(SimBlockSchema.safeParse({ type: "sim", sim: "projectile", params: { wind: 1 } }).success).toBe(false);
    expect(SimBlockSchema.safeParse({ type: "sim", sim: "projectile", params: { constructor: 1 } }).success).toBe(false);
    expect(SimBlockSchema.safeParse({ type: "sim", sim: "bitcoin-miner", params: {} }).success).toBe(false);
    expect(Object.keys(SIM_SPECS)).toHaveLength(6);
  });
});

describe("the envelope", () => {
  const callout = (text: string): VisualBlock => ({ type: "callout", tone: "key", text });

  it("keeps valid blocks and reports invalid ones with their position", () => {
    const r = parseVisualEnvelope({ v: 1, blocks: [callout("ok"), { type: "plot", x: { min: 0, max: 1 }, functions: [{ expr: "foo(x)" }] }, { type: "nope" }, callout("also ok")] });
    expect(r.ok).toBe(true);
    expect(r.envelope.blocks).toHaveLength(2);
    expect(r.rejected.map((x) => [x.index, x.type])).toEqual([[1, "plot"], [2, "nope"]]);
    expect(r.rejected[1]!.reason).toMatch(/unknown block type/);
  });

  it("rejects the envelope when the version or shape is wrong, and never throws", () => {
    for (const bad of [null, 5, "x", [], {}, { v: 2, blocks: [] }, { v: 1 }, { v: 1, blocks: "x" }]) {
      const r = parseVisualEnvelope(bad);
      expect(r.ok).toBe(false);
      expect(r.envelope.blocks).toEqual([]);
    }
  });

  it("caps blocks per message and bytes per message", () => {
    const many = Array.from({ length: MAX_BLOCKS_PER_MESSAGE + 3 }, (_, i) => callout(`n${i}`));
    const r = parseVisualEnvelope({ v: 1, blocks: many });
    expect(r.envelope.blocks).toHaveLength(MAX_BLOCKS_PER_MESSAGE);
    expect(r.rejected).toHaveLength(3);
    expect(VisualEnvelopeSchema.safeParse({ v: 1, blocks: many }).success).toBe(false);

    const big = (i: number): VisualBlock => ({ type: "table", columns: ["a"], rows: Array.from({ length: 50 }, () => ["x".repeat(590)]), title: `t${i}` });
    const r2 = parseVisualEnvelope({ v: 1, blocks: [big(1), big(2), big(3)] });
    expect(r2.envelope.blocks.length).toBeLessThan(3);
    expect(r2.rejected.some((x) => /60 KB/.test(x.reason))).toBe(true);
    expect(new TextEncoder().encode(JSON.stringify(r2.envelope)).length).toBeLessThanOrEqual(60 * 1024 + 64);
  });

  it("property: any JSON value goes in, a valid envelope comes out, and every kept block re-validates", () => {
    fc.assert(
      fc.property(fc.jsonValue(), fc.array(fc.jsonValue(), { maxLength: 20 }), (any, blocks) => {
        for (const input of [any, { v: 1, blocks }]) {
          const r = parseVisualEnvelope(input);
          expect(r.envelope.blocks.length).toBeLessThanOrEqual(MAX_BLOCKS_PER_MESSAGE);
          for (const b of r.envelope.blocks) expect(VisualBlockSchema.safeParse(b).success).toBe(true);
        }
      }),
      { numRuns: 200 },
    );
  });

  it("property: random flow blocks are accepted exactly when they are acyclic with known endpoints", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 12 }),
        fc.array(fc.tuple(fc.integer({ min: 0, max: 14 }), fc.integer({ min: 0, max: 14 })), { maxLength: 30 }),
        (n, pairs) => {
          const ids = Array.from({ length: n }, (_, i) => `n${i}`);
          const edges = pairs.map(([a, b]) => ({ from: `n${a}`, to: `n${b}` }));
          const known = edges.every((e) => ids.includes(e.from) && ids.includes(e.to));
          const expected = known && findCycle(ids, edges) === null;
          const r = parseVisualEnvelope({ v: 1, blocks: [{ type: "flow", layout: "dag", nodes: ids.map(node), edges }] });
          expect(r.envelope.blocks.length === 1).toBe(expected);
        },
      ),
      { numRuns: 300 },
    );
  });

  it("produces a JSON Schema for the model, with the block types and the caps in it", () => {
    const schema = JSON.stringify(visualEnvelopeJsonSchema());
    for (const t of ["flow", "plot", "quiz", "callout", "sim"]) expect(schema).toContain(`"${t}"`);
    expect(schema).toContain('"maxItems":12');
  });
});

describe("course, thread, message, job and citation records", () => {
  const unit = (id: string) => ({ id, title: id, order: 0 });
  const course = (over = {}) => ({ id: "c1", title: "OS", units: [unit("u1"), unit("u2")], createdAt: 1, updatedAt: 1, ...over });

  it("fills course defaults", () => {
    const c = CourseSchema.parse(course());
    expect(c.units[0]).toMatchObject({ status: "outline", topics: [] });
    expect(c.buildPrefs).toEqual({ where: "cloud", auto: true, enrichWithWeb: false });
  });

  it("reads every stored build location as the cloud, where units really build", () => {
    for (const where of ["cloud", "device", "mix"] as const) {
      expect(CourseSchema.parse({ ...course(), buildPrefs: { where, auto: true, enrichWithWeb: false } }).buildPrefs.where).toBe("cloud");
    }
    expect(CourseSchema.parse({ ...course(), buildPrefs: { auto: false, enrichWithWeb: false } }).buildPrefs.where).toBe("cloud");
  });

  it("rejects duplicate units, exams on unknown units, a non-flow roadmap and too many units", () => {
    expect(CourseSchema.safeParse(course({ units: [unit("u1"), unit("u1")] })).success).toBe(false);
    expect(CourseSchema.safeParse(course({ exams: [{ unitIds: ["nope"], date: "2026-12-01" }] })).success).toBe(false);
    expect(CourseSchema.safeParse(course({ exams: [{ unitIds: ["u1"], date: "1 Dec" }] })).success).toBe(false);
    expect(CourseSchema.safeParse(course({ roadmap: { type: "callout", text: "x" } })).success).toBe(false);
    expect(CourseSchema.safeParse(course({ roadmap: flow(["u1", "u2"], [["u1", "u2"]]) })).success).toBe(true);
    expect(CourseSchema.safeParse(course({ units: Array.from({ length: 61 }, (_, i) => unit(`u${i}`)) })).success).toBe(false);
  });

  it("keeps verified citations only and flags partly unverified answers", () => {
    const cites = [{ passageId: "p1" }, { passageId: "p2" }, { passageId: "ghost" }];
    expect(verifyCitations(cites, ["p1", "p2"])).toEqual({ citations: cites.slice(0, 2), partlyUnverified: true });
    expect(verifyCitations(cites.slice(0, 2), ["p1", "p2"], 2)).toMatchObject({ partlyUnverified: false });
    expect(verifyCitations(cites.slice(0, 2), ["p1", "p2"], 3)).toMatchObject({ partlyUnverified: true });
  });

  it("accepts a message with blocks and rejects one with an invalid block", () => {
    const m = { id: "m1", role: "tutor", text: "hi", createdAt: 1 };
    expect(MessageSchema.safeParse({ ...m, blocks: [{ type: "callout", text: "x" }], citations: [{ passageId: "p1", sourceId: "s1", quote: "q" }] }).success).toBe(true);
    expect(MessageSchema.safeParse({ ...m, blocks: [{ type: "plot" }] }).success).toBe(false);
    expect(MessageSchema.safeParse({ ...m, citations: [{ passageId: "p1", sourceId: "s1", quote: "q", webUrl: "javascript:alert(1)" }] }).success).toBe(false);
  });

  it("uses one id format across course, roadmap links and packs", () => {
    const id = "Kx9QpL2mNa7Rt1Vw3YzB";
    const c = course({ units: [unit(id)], roadmap: { type: "flow", nodes: [{ id: "n1", label: "U", link: { unitId: id } }], edges: [] } });
    expect(CourseSchema.safeParse(c).success).toBe(true);
    expect(PackSchema.shape.courseId.safeParse(id).success).toBe(true);
    expect(PackSchema.shape.unitId.safeParse(id).success).toBe(true);
  });

  it("does not treat object prototype names as constants in expressions", () => {
    for (const bad of ["constructor", "constructor^0", "toString", "valueOf+1", "hasOwnProperty"]) expect(PlotBlockSchema.safeParse({ type: "plot", x: { min: 0, max: 1 }, functions: [{ expr: bad }] }).success, bad).toBe(false);
  });

  it("rejects a non-http source grounding address", () => {
    const s = { id: "s1", kind: "search", title: "t", createdAt: 1 };
    expect(SourceSchema.safeParse({ ...s, grounding: [{ uri: "javascript:alert(1)" }] }).success).toBe(false);
    expect(SourceSchema.safeParse({ ...s, grounding: [{ uri: "https://example.com" }] }).success).toBe(true);
  });

  it("keeps Google's Search suggestions markup on a source and a message, bounded", () => {
    const s = { id: "s1", kind: "search", title: "t", createdAt: 1 };
    expect(SourceSchema.safeParse({ ...s, searchEntry: "<div>chip</div>" }).success).toBe(true);
    expect(SourceSchema.safeParse({ ...s, searchEntry: "x".repeat(8001) }).success).toBe(false);
    const m = { id: "m1", role: "tutor", text: "a", createdAt: 1 };
    expect(MessageSchema.safeParse({ ...m, searchEntry: "<div>chip</div>" }).success).toBe(true);
    expect(MessageSchema.safeParse({ ...m, searchEntry: "x".repeat(8001) }).success).toBe(false);
  });

  it("fills thread defaults", () => {
    const t = ThreadSchema.parse({ id: "t1", updatedAt: 1 });
    expect(t).toMatchObject({ courseId: null, mode: "guide", scope: { course: true, web: false, sourceIds: [] }, summary: "" });
  });

  it("describes jobs and the moves between their states", () => {
    const j = JobSchema.parse({ id: "j1", kind: "unit.build", createdAt: 1, updatedAt: 1 });
    expect(j).toMatchObject({ state: "queued", attempts: 0, where: "auto", progress: { done: 0, total: 0 } });
    expect(JobSchema.safeParse({ id: "j1", kind: "mine-bitcoin", createdAt: 1, updatedAt: 1 }).success).toBe(false);
    expect(canTransition("queued", "running")).toBe(true);
    expect(canTransition("done", "running")).toBe(false);
    expect(canTransition("failed", "queued")).toBe(true);
    // every state is reachable and nothing moves to itself
    for (const s of JOB_STATES) expect(canTransition(s, s)).toBe(false);
  });
});
