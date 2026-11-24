import { describe, expect, it } from "vitest";
import { costAvoidedMicros, formatMicros } from "./costModel";
import { MIN_TIMED_ANSWERS, percentile, summarizeUsage, type CountedTrace } from "./usageStats";

const t = (over: Partial<CountedTrace> = {}): CountedTrace => ({
  kind: "explain",
  target: "device",
  fellBack: false,
  reason: "local-model-ready",
  startedAt: 1000,
  firstChunkMs: 400,
  latencyMs: 2000,
  inTokensEst: 1000,
  outTokensEst: 200,
  ...over,
});

describe("summarizeUsage", () => {
  it("is empty and has no share before any run", () => {
    const s = summarizeUsage([]);
    expect(s).toMatchObject({ total: 0, device: 0, cloud: 0, share: null, avoidedMicros: 0 });
    expect(s.firstWord.device).toEqual({ n: 0, p50: null, p90: null });
  });

  it("counts where runs went and gives the cloud runs' reasons and escalations", () => {
    const s = summarizeUsage([
      t(),
      t(),
      t({ target: "cloud", reason: "needs-cloud-capability", needs: ["pdf"], kind: "research" }),
      t({ target: "cloud", reason: "escalated-low-confidence", fellBack: true, kind: "grade" }),
      t({ target: "cloud", reason: "escalated-low-confidence", fellBack: true, kind: "grade" }),
    ]);
    expect(s).toMatchObject({ total: 5, device: 2, cloud: 3, share: 0.4 });
    expect(s.escalations).toEqual([{ reason: "escalated-low-confidence", count: 2 }]);
    expect(s.cloudReasons).toEqual([
      { reason: "escalated-low-confidence", count: 2 },
      { reason: "needs-pdf", count: 1 },
    ]);
    expect(s.kinds.find((k) => k.kind === "grade")).toEqual({ kind: "grade", device: 0, cloud: 2 });
  });

  it("leaves out probes and warm-ups, and runs outside the period", () => {
    const s = summarizeUsage([t({ kind: "probe" }), t({ kind: "warmup" }), t({ startedAt: 50 }), t({ startedAt: 1500 })], { from: 1000, to: 2000 });
    expect(s.total).toBe(1);
  });

  it("shows a speed only with enough timed answers, and skips runs with no first word", () => {
    const few = summarizeUsage(Array.from({ length: MIN_TIMED_ANSWERS - 1 }, () => t()));
    expect(few.firstWord.device).toEqual({ n: MIN_TIMED_ANSWERS - 1, p50: null, p90: null });
    const many = summarizeUsage([...Array.from({ length: 9 }, (_, i) => t({ firstChunkMs: (i + 1) * 100 })), t({ firstChunkMs: null })]);
    expect(many.firstWord.device).toEqual({ n: 9, p50: 500, p90: 900 });
    expect(many.whole.device.n).toBe(10);
  });

  it("prices only on-device runs, and counts how many used estimated tokens", () => {
    const s = summarizeUsage([t({ tokensEstimated: true }), t({ target: "cloud", reason: "offline" })]);
    expect(s.avoidedMicros).toBe(costAvoidedMicros(1000, 200));
    expect(s.estimatedRuns).toBe(1);
    expect(s.deviceTokens).toBe(1200);
  });
});

describe("percentile", () => {
  it("uses nearest rank", () => {
    expect(percentile([], 50)).toBeNull();
    expect(percentile([5], 90)).toBe(5);
    expect(percentile([4, 1, 3, 2], 50)).toBe(2);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 90)).toBe(9);
  });
});

describe("cost model", () => {
  it("prices tokens at the stated assumption and formats small amounts honestly", () => {
    // 1M input tokens at $0.30 is 300,000 millionths of a dollar.
    expect(costAvoidedMicros(1_000_000, 0)).toBe(300_000);
    expect(costAvoidedMicros(0, 1_000_000)).toBe(2_500_000);
    expect(costAvoidedMicros(-5, -5)).toBe(0);
    expect(formatMicros(0)).toBe("$0.00");
    expect(formatMicros(1_200)).toBe("less than $0.01");
    expect(formatMicros(2_500_000)).toBe("$2.50");
  });
});
