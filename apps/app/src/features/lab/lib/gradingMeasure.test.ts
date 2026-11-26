import { createKernel, type GenerateRequest, type GenerateResult, type ModelAdapter } from "@learning-os/kernel";
import { testEnv } from "@learning-os/kernel/testing";
import { describe, expect, it } from "vitest";
import { PARTIAL_IDS, renderMeasurementMarkdown, runGradingMeasurement, summarizeArm, type GradingMeasurement } from "./gradingMeasure";
import { corpus } from "./hybridLab";

const textOf = (req: GenerateRequest) => req.parts.map((p) => (p.type === "text" ? p.text : "")).join("\n");

/**
 * A fake model for the measurement: grades every answer exactly as a person did, except for the answers named in `misbehave`
 * (a truncated first reply that the repair fixes, a reply that never parses, a repeated criterion id). It says where it ran
 * from the request's mode, as the real adapter does, and counts the calls.
 */
function fake(misbehave: Record<string, "truncate-once" | "never-json" | "duplicate-ids"> = {}) {
  const calls: GenerateRequest[] = [];
  const adapter: ModelAdapter = {
    async generate(req, onChunk): Promise<GenerateResult> {
      calls.push(req);
      const text = textOf(req);
      const item = corpus.grading.find((g) => text.includes(g.stem) && text.includes(g.answer))!;
      const repairing = /could not be used/.test(text);
      let left = item.referenceMarks;
      const marks = item.criteria.map((c, i) => {
        const given = Math.min(c.marks, left);
        left -= given;
        return { id: `c${i + 1}`, marks: given, reason: "r" };
      });
      const good = JSON.stringify({ criteria: marks, feedback: "f", confidence: 0.9 });
      const how = misbehave[item.id];
      const out =
        how === "never-json" ? "I could not grade this answer."
        : how === "truncate-once" && !repairing ? good.slice(0, 40)
        : how === "duplicate-ids" ? JSON.stringify({ criteria: [...marks, { ...marks[0]!, marks: marks[0]!.marks === 0 ? 1 : 0 }], feedback: "f", confidence: 0.9 })
        : good;
      onChunk?.(out);
      return { text: out, source: req.mode === "ONLY_ON_DEVICE" ? "device" : "cloud", inTokens: 100, outTokens: 30 } as GenerateResult;
    },
  };
  return { adapter, calls };
}

const measure = (adapter: ModelAdapter, env = {}, labEnv = { online: true, deviceReady: true }, runs = 20): Promise<GradingMeasurement> =>
  runGradingMeasurement(createKernel({ adapter, env: () => testEnv(env), limits: { buckets: false, retry: false } }), { env: labEnv, runs });

describe("the grading measurement", () => {
  it("runs 20 gradings on each arm over the fixed answer set, the device arm on the device and the cloud arm in the cloud", async () => {
    const { adapter, calls } = fake();
    const m = await measure(adapter);
    expect(m.device.status === "ran" && m.device.runs).toHaveLength(20);
    expect(m.cloud.status === "ran" && m.cloud.runs).toHaveLength(20);
    if (m.device.status !== "ran" || m.cloud.status !== "ran") return;
    expect(m.device.runs.map((r) => r.itemId)).toEqual(corpus.grading.map((g) => g.id));
    expect(m.device.runs.every((r) => r.status === "ok")).toBe(true);
    expect(m.cloud.runs.every((r) => r.status === "ok")).toBe(true);
    expect(calls.filter((c) => c.mode === "ONLY_ON_DEVICE")).toHaveLength(20);
    expect(calls.filter((c) => c.mode !== "ONLY_ON_DEVICE")).toHaveLength(20);
    const s = summarizeArm(m.cloud.runs);
    expect(s).toMatchObject({ attempted: 20, completed: 20, invalidJson: 0, repaired: 0, failureRate: 0, withinOne: 20 });
    expect(s.inTokens).toBe(2000);
  });

  it("counts a repaired run, a run that never parses, and a repeated criterion id, each in its own column", async () => {
    const { adapter } = fake({ osmosis: "truncate-once", loop: "never-json", acid: "duplicate-ids" });
    const m = await measure(adapter);
    if (m.cloud.status !== "ran") throw new Error("cloud did not run");
    const s = summarizeArm(m.cloud.runs);
    expect(s.attempted).toBe(20);
    expect(s.repaired).toBe(1);
    expect(s.invalidJson).toBe(1);
    expect(s.schemaMismatch).toBe(1);
    expect(s.duplicateIdFailures).toBe(1);
    expect(s.completed).toBe(18);
    expect(m.cloud.runs.find((r) => r.itemId === "osmosis")).toMatchObject({ status: "ok", repaired: true, calls: 2 });
    expect(m.cloud.runs.find((r) => r.itemId === "acid")?.failure).toMatchObject({ kind: "SCHEMA_MISMATCH", duplicateIds: true });
  });

  it("records an arm that cannot run as skipped with the reason, never as results", async () => {
    const { adapter, calls } = fake();
    const noDevice = await measure(adapter, { device: "unavailable" }, { online: true, deviceReady: false });
    expect(noDevice.device).toEqual({ status: "skipped", why: "no-local-model" });
    expect(noDevice.cloud.status).toBe("ran");
    const offline = await measure(adapter, {}, { online: false, deviceReady: true });
    expect(offline.cloud).toEqual({ status: "skipped", why: "offline" });
    expect(calls.length).toBeGreaterThan(0);
  });

  it("does not count a cloud answer as an on-device one", async () => {
    // The model answers from the cloud whatever was asked: the device arm must fail, not record a result.
    const adapter: ModelAdapter = { async generate() { return { text: "{}", source: "cloud" } as GenerateResult; } };
    const m = await measure(adapter, { device: "unavailable" }, { online: true, deviceReady: true }, 2);
    expect(m.device.status === "ran" && m.device.runs.every((r) => r.status === "failed")).toBe(true);
  });

  it("writes a Markdown table with the reliability counts, the partial-credit answers and the failed runs", async () => {
    const { adapter } = fake({ loop: "never-json" });
    const m = await measure(adapter);
    const md = renderMeasurementMarkdown(m, { model: "test model" });
    expect(md).toContain("## Reliability");
    expect(md).toContain("| INVALID_JSON failures | 1 | 1 |");
    expect(md).toContain("## Partial-credit answers, device against a person");
    for (const id of PARTIAL_IDS) expect(md).toContain(`| ${id} | 1 of`);
    expect(md).toContain("## Failed runs");
    expect(PARTIAL_IDS).toEqual(expect.arrayContaining(["osmosis-part", "photosynthesis-part", "mitosis-part", "ww1-part"]));
  });

  it("writes a table that says so when an arm did not run", async () => {
    const { adapter } = fake();
    const md = renderMeasurementMarkdown(await measure(adapter, {}, { online: false, deviceReady: true }));
    expect(md).toContain("not run (the browser was offline)");
  });
});
