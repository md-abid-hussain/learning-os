import { VisualEnvelopeSchema, PackSchema } from "@learning-os/schema";
import { describe, expect, it } from "vitest";
import linear from "../../../../../../samples/packs/linear-equations-argon.pack.json";
import { labelPassages } from "@/features/library/lib/ask";
import { passagesOfPack, restrictToPinned } from "./material";
import { buildTurnTask, tidyFlows, MODE_INFO, planTurn, recentHistory, visualTask, VisualAnswerSchema, VISUAL_KINDS, type VisualKind } from "./turn";
import deviceWaterCycle from "./fixtures/device-water-cycle-flow.json";
import devicePaging from "./fixtures/device-paging-flow-capital-ids.json";

const pack = PackSchema.parse(linear);
const env = { platform: "web" as const, online: true, device: "ready" as const, deviceSpeed: "fast" as const, policyDeviceOnly: false, cloudBudgetExhausted: false };

describe("tutor material", () => {
  it("makes stable, unique passages from a pack, with the concept as their anchor", () => {
    const a = passagesOfPack(pack);
    const b = passagesOfPack(pack);
    expect(a.length).toBeGreaterThan(pack.concepts.length);
    expect(a.map((p) => p.id)).toEqual(b.map((p) => p.id));
    expect(new Set(a.map((p) => p.id)).size).toBe(a.length);
    expect(a.every((p) => p.sourceId === pack.id && p.text.length <= 3900 && p.anchor)).toBe(true);
  });
});

describe("a tutor turn", () => {
  const sent = labelPassages(passagesOfPack(pack).slice(0, 3), new Map([[pack.id, { id: pack.id, title: "Linear equations" }]]));
  const base = { question: "why subtract both sides?", courseTitle: "Maths", sent, history: [], weak: ["Isolating a variable"], web: false };

  it("gives each mode its own instruction and keeps the labelled passages and the question as data", () => {
    const instructions = new Set(Object.values(MODE_INFO).map((m) => m.instruction));
    expect(instructions.size).toBe(4);
    const guide = buildTurnTask({ ...base, mode: "guide" });
    expect(guide.system).toContain("Do NOT give the final answer first");
    expect(guide.kind).toBe("tutor.turn");
    const text = JSON.stringify(guide.parts);
    expect(text).toContain("[P1]");
    expect(text).toContain("why subtract both sides?");
    expect(text).toContain("Cite the passages");
  });
  it("quizzes the weak concepts, and only in Quiz me", () => {
    expect(buildTurnTask({ ...base, mode: "quiz" }).system).toContain("Isolating a variable");
    expect(buildTurnTask({ ...base, mode: "explain" }).system).not.toContain("Isolating a variable");
  });
  it("turns on grounding only when the web switch is on", () => {
    expect(buildTurnTask({ ...base, mode: "explain" }).searchGrounding).toBeUndefined();
    expect(buildTurnTask({ ...base, mode: "explain", web: true }).searchGrounding).toBe(true);
  });
  it("carries the last two exchanges for the device and more for the cloud", () => {
    const m = Array.from({ length: 12 }, (_, i) => ({ role: (i % 2 ? "tutor" : "user") as "user" | "tutor", text: `t${i}` }));
    expect(recentHistory(m, 2).map((x) => x.text)).toEqual(["t8", "t9", "t10", "t11"]);
    expect(recentHistory(m, 8)).toHaveLength(12);
  });
  it("plans a device turn when the model is ready, the cloud with the web on, and the whole course for a big cloud scope", () => {
    const input = { env, mode: "explain" as const, web: false, question: "why", scopeTokens: 20_000, passageCount: 60, threadTokens: 200 };
    expect(planTurn(input).target).toBe("device");
    const web = planTurn({ ...input, web: true });
    expect(web.target).toBe("cloud");
    expect(planTurn({ ...input, env: { ...env, device: "unavailable" } })).toMatchObject({ target: "cloud", shape: "whole" });
  });
});

describe("visual requests", () => {
  it("asks for one block of one kind, with a schema that has no length or pattern limits", () => {
    for (const kind of Object.keys(VISUAL_KINDS) as VisualKind[]) {
      const task = visualTask(kind, "A process has memory; a thread shares it.", "processes?");
      expect(task.kind).toBe("visual.block");
      const text = JSON.stringify(task.schema);
      for (const heavy of ["maxItems", "maxLength", "pattern"]) expect(text).not.toContain(`"${heavy}"`);
    }
  });
  it("accepts a valid block of the asked kind and rejects markup, through the shared validator", () => {
    expect(VisualEnvelopeSchema.safeParse({ v: 1, blocks: [{ type: "cards", cards: [{ front: "q", back: "a" }] }] }).success).toBe(true);
    expect(VisualEnvelopeSchema.safeParse({ v: 1, blocks: [{ type: "callout", tone: "tip", text: "<script>x</script>" }] }).success).toBe(false);
  });
});

describe("a loop drawn by the device model", () => {
  // Captured from the on-device model (Chrome 158, Gemma) for "Draw this" on a water-cycle answer: layout "tree" with an edge back to the start,
  // which the flow schema refuses. Two refused tries (about 30 s each) ended in "That could not be drawn".
  it("is refused by the flow schema as the model wrote it", () => {
    expect(VisualEnvelopeSchema.safeParse(deviceWaterCycle).success).toBe(false);
  });
  it("is read as a radial map instead of costing a repair round", () => {
    const r = VisualAnswerSchema.safeParse(deviceWaterCycle);
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.blocks[0]).toMatchObject({ type: "flow", layout: "radial" });
  });
  it("changes only a flow whose fault is a loop", () => {
    const line = { type: "flow", layout: "dag", nodes: [{ id: "a", label: "A", kind: "step" }, { id: "b", label: "B", kind: "step" }], edges: [{ from: "a", to: "b" }] };
    expect(tidyFlows({ v: 1, blocks: [line] })).toEqual({ v: 1, blocks: [line] });
    const bad = { ...line, edges: [{ from: "a", to: "zzz" }] };
    expect(VisualAnswerSchema.safeParse({ v: 1, blocks: [bad] }).success).toBe(false); // an unknown node is still refused
    expect(tidyFlows("text")).toBe("text");
    expect(tidyFlows({ v: 1, blocks: [null, 3] })).toEqual({ v: 1, blocks: [null, 3] });
  });
  it("reads ids written as A or 'Step 1' and drops made-up links, as the device model wrote them", () => {
    const flow = { type: "flow", layout: "dag", nodes: [{ id: "A", label: "Start", link: { unitId: "x y" } }, { id: "Step 1", label: "Next", kind: "end" }], edges: [{ from: "A", to: "Step 1" }] };
    const r = VisualAnswerSchema.safeParse({ v: 1, blocks: [flow] });
    expect(r.success).toBe(true);
    if (r.success) {
      const b = r.data.blocks[0] as unknown as { nodes: { id: string; link?: unknown }[]; edges: { from: string; to: string }[] };
      expect(b.nodes.map((n) => n.id)).toEqual(["a", "step-1"]);
      expect(b.nodes.some((n) => n.link)).toBe(false);
      expect(b.edges[0]).toMatchObject({ from: "a", to: "step-1" });
    }
  });
  it("reads the paging diagram the device wrote with capital-letter ids (captured, refused as written)", () => {
    expect(VisualEnvelopeSchema.safeParse(devicePaging).success).toBe(false);
    expect(VisualAnswerSchema.safeParse(devicePaging).success).toBe(true);
  });
  it("still refuses what it cannot tidy: markup in a label, or an edge to a node that is not there", () => {
    const base = { type: "flow", layout: "dag", nodes: [{ id: "a", label: "<script>x</script>" }], edges: [] };
    expect(VisualAnswerSchema.safeParse({ v: 1, blocks: [base] }).success).toBe(false);
    expect(VisualAnswerSchema.safeParse({ v: 1, blocks: [{ ...base, nodes: [{ id: "a", label: "A" }], edges: [{ from: "a", to: "b" }] }] }).success).toBe(false);
  });
  it("asks the model to use a radial layout for a loop and to leave out links", () => {
    const ask = visualTask("diagram", "The water cycle.", "water cycle?").parts[0];
    expect(ask && "text" in ask ? ask.text : "").toMatch(/radial/);
  });
});

describe("pinned sources", () => {
  const passage = (id: string, sourceId: string, tokens: number) => ({ id, sourceId, ord: 0, text: id, tokens });
  const material = { passages: [passage("a", "s1", 10), passage("b", "s2", 20), passage("c", "s3", 30)], titles: new Map([["s1", "One"], ["s2", "Two"], ["s3", "Three"]]), tokens: 60 };
  it("reads only the pinned sources and counts their tokens", () => {
    const only = restrictToPinned(material, ["s2", "s3"]);
    expect(only.passages.map((p) => p.id)).toEqual(["b", "c"]);
    expect([...only.titles.keys()]).toEqual(["s2", "s3"]);
    expect(only.tokens).toBe(50);
  });
  it("reads everything when nothing is pinned, or when every pin is gone", () => {
    expect(restrictToPinned(material, []).passages).toHaveLength(3);
    expect(restrictToPinned(material, ["gone"]).passages).toHaveLength(3);
  });
  it("ignores a gone pin but keeps the live ones", () => {
    expect(restrictToPinned(material, ["gone", "s1"]).passages.map((p) => p.id)).toEqual(["a"]);
  });
});

describe("a long thread with a summary", () => {
  const input = { env, mode: "check" as const, web: false, question: "why", scopeTokens: 8_000, passageCount: 32, threadTokens: 6_000 };
  it("is no longer forced to the cloud for being long, so the device keeps a small prompt", () => {
    expect(planTurn(input)).toMatchObject({ target: "cloud", shape: "whole" });
    const withSummary = planTurn({ ...input, threadTokens: 300, summaryTokens: 300 });
    expect(withSummary).toMatchObject({ target: "device", shape: "retrieve" });
    expect(withSummary.passages).toBeLessThanOrEqual(6);
  });
});
