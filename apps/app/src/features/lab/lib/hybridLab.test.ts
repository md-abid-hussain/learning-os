import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { createKernel, type GenerateRequest, type GenerateResult, type ModelAdapter } from "@learning-os/kernel";
import { testEnv } from "@learning-os/kernel/testing";
import { corpus, runLab, searchSummary, summarize, type LabResult } from "./hybridLab";

const textOf = (req: GenerateRequest) => req.parts.map((p) => (p.type === "text" ? p.text : "")).join("\n");

/** A model that marks every answer with `marksPerCriterion` per criterion, writes a short explanation, and says where it ran. */
function fake(opts: { marksPerCriterion?: number; hintText?: string; sourceFor?: (req: GenerateRequest) => "device" | "cloud" } = {}) {
  const calls: GenerateRequest[] = [];
  const adapter: ModelAdapter = {
    async generate(req, onChunk): Promise<GenerateResult> {
      calls.push(req);
      const text = textOf(req);
      const source = opts.sourceFor ? opts.sourceFor(req) : req.mode === "ONLY_IN_CLOUD" ? "cloud" : "device";
      let out: string;
      if (/re-rank search results/.test(req.system ?? "")) {
        // Puts the second candidate first: right for some queries and wrong for others, like a real model.
        out = "[2,1]";
      } else if (req.schema) {
        const item = corpus.grading.find((g) => text.includes(g.stem))!;
        out = JSON.stringify({
          criteria: item.criteria.map((_c, i) => ({ id: `c${i + 1}`, marks: opts.marksPerCriterion ?? 1, reason: "r" })),
          feedback: "f",
          confidence: 0.9,
        });
      } else if (/hint/i.test(req.system ?? "")) {
        out = opts.hintText ?? "Think about the first step.";
      } else {
        out = "A short explanation of the idea in a few words.";
      }
      onChunk?.(out);
      return { text: out, source };
    },
  };
  return { adapter, calls };
}

const run = (adapter: ModelAdapter, env = {}, labEnv = { online: true, deviceReady: true }) =>
  runLab(createKernel({ adapter, env: () => testEnv(env), limits: { buckets: false, retry: false } }), { env: labEnv });

describe("the corpus", () => {
  it("is the size the lab promises, with sensible marks", () => {
    expect(corpus.grading).toHaveLength(20);
    expect(corpus.explain).toHaveLength(10);
    expect(corpus.hints).toHaveLength(10);
    for (const g of corpus.grading) {
      expect(g.referenceMarks).toBeLessThanOrEqual(g.criteria.reduce((s, c) => s + c.marks, 0));
      expect(g.answer.length).toBeGreaterThan(0);
    }
    expect(new Set(corpus.grading.map((g) => g.id)).size).toBe(20);
    // A spread of full, partial and wrong answers, so agreement is not trivial.
    expect(corpus.grading.some((g) => g.referenceMarks === 0)).toBe(true);
    expect(corpus.grading.some((g) => g.referenceMarks > 0 && g.referenceMarks < g.criteria.length)).toBe(true);
  });
});

describe("running the lab", () => {
  it("runs every item on both arms, the device arm kept on the device and the cloud arm sent to the cloud, through the Kernel", async () => {
    const { adapter, calls } = fake();
    const result = await run(adapter);
    const total = (20 + 10 + 10 + corpus.search.queries.length) * 2;
    expect(calls).toHaveLength(total);
    expect(calls.filter((c) => c.mode === "ONLY_ON_DEVICE")).toHaveLength(total / 2);
    expect(calls.filter((c) => c.mode === "ONLY_IN_CLOUD")).toHaveLength(total / 2);
    for (const row of [...result.grading, ...result.explain, ...result.hints]) {
      expect(row.device.status).toBe("ok");
      expect(row.cloud.status).toBe("ok");
    }
  });

  it("skips the device arm with no local model, and calls nothing on the device", async () => {
    const { adapter, calls } = fake();
    const result = await run(adapter, { device: "unavailable" }, { online: true, deviceReady: false });
    expect(result.grading.every((r) => r.device.status === "skipped" && (r.device as { why: string }).why === "no-local-model")).toBe(true);
    expect(calls.every((c) => c.mode === "ONLY_IN_CLOUD")).toBe(true);
    expect(summarize(result).deviceShare).toMatchObject({ completed: 0, attempted: 40 + corpus.search.queries.length });
  });

  it("skips the cloud arm offline, and the device arm still runs", async () => {
    const { adapter, calls } = fake();
    const result = await run(adapter, { online: false }, { online: false, deviceReady: true });
    expect(result.explain.every((r) => r.cloud.status === "skipped" && r.device.status === "ok")).toBe(true);
    expect(calls.every((c) => c.mode === "ONLY_ON_DEVICE")).toBe(true);
    expect(summarize(result).notRun.some((n) => n.arm === "cloud" && /offline/i.test(n.why))).toBe(true);
  });

  it("never counts a cloud answer as an on-device one", async () => {
    // A device-only request that somehow came back from the cloud is a failure, not a device result.
    const { adapter } = fake({ sourceFor: () => "cloud" });
    const result = await run(adapter);
    expect(result.explain.every((r) => r.device.status === "failed")).toBe(true);
    expect(summarize(result).deviceShare.completed).toBe(0);
  });

  it("counts a hint that gives the answer away", async () => {
    const { adapter } = fake({ hintText: "The answer is 4, so x = 4." });
    const summary = summarize(await run(adapter));
    expect(summary.hints.device.revealing).toBeGreaterThan(0);
    expect(summary.hints.device.of).toBe(10);
  });

  it("stops when asked and records the rest as stopped", async () => {
    const { adapter } = fake();
    const controller = new AbortController();
    controller.abort();
    const result = await runLab(createKernel({ adapter, env: () => testEnv(), limits: { buckets: false, retry: false } }), { env: { online: true, deviceReady: true }, signal: controller.signal });
    expect(result.grading.every((r) => r.device.status === "skipped")).toBe(true);
  });

  it("reports progress up to the total, and wraps the run", async () => {
    const { adapter } = fake();
    const seen: number[] = [];
    let wrapped = false;
    await runLab(createKernel({ adapter, env: () => testEnv(), limits: { buckets: false, retry: false } }), {
      env: { online: true, deviceReady: true },
      onProgress: (p) => seen.push(p.done),
      wrap: async (work) => {
        wrapped = true;
        return work();
      },
    });
    expect(wrapped).toBe(true);
    expect(seen.every((d, i) => i === 0 || d >= seen[i - 1]!)).toBe(true);
    expect(Math.max(...seen)).toBe((20 + 10 + 10 + corpus.search.queries.length) * 2 - 1);
  });
});

describe("the search corpus and its comparison", () => {
  it("has labelled queries whose right passage exists", () => {
    const ids = new Set(corpus.search.passages.map((p) => p.id));
    expect(corpus.search.queries.length).toBeGreaterThanOrEqual(8);
    expect(corpus.search.queries.every((q) => ids.has(q.expected))).toBe(true);
    expect(new Set(corpus.search.queries.map((q) => q.id)).size).toBe(corpus.search.queries.length);
  });
  it("measures BM25 alone with no model, and each re-rank on its own arm", async () => {
    const { adapter, calls } = fake();
    const result = await run(adapter);
    const rerankCalls = calls.filter((c) => /re-rank search results/.test(c.system ?? ""));
    expect(rerankCalls.filter((c) => c.mode === "ONLY_ON_DEVICE")).toHaveLength(corpus.search.queries.length);
    expect(rerankCalls.filter((c) => c.mode === "ONLY_IN_CLOUD")).toHaveLength(corpus.search.queries.length);
    const summary = summarize(result).search;
    expect(summary.items).toBe(corpus.search.queries.length);
    expect(summary.bm25.of).toBe(summary.items);
    expect(summary.device.of).toBe(summary.items);
    expect(summary.cloud.of).toBe(summary.items);
  });
  it("still measures BM25 with no model at all, and says the re-rank arms did not run", async () => {
    const { adapter, calls } = fake();
    const result = await run(adapter, { device: "unavailable", online: false }, { online: false, deviceReady: false });
    expect(calls).toHaveLength(0);
    const summary = summarize(result);
    expect(summary.search.bm25.of).toBe(corpus.search.queries.length);
    expect(summary.search.device.of).toBe(0);
    expect(summary.search.cloud.of).toBe(0);
  });
  it("a model that puts the second result first gets a worse score than the search, when the search was right", () => {
    const rows = [
      { id: "a", query: "q", bm25: { rank: 1 }, device: { status: "ok" as const, firstWordMs: 1, totalMs: 2, rank: 2 }, cloud: { status: "skipped" as const, why: "offline" as const } },
      { id: "b", query: "q", bm25: { rank: 2 }, device: { status: "ok" as const, firstWordMs: 1, totalMs: 2, rank: 1 }, cloud: { status: "skipped" as const, why: "offline" as const } },
      { id: "c", query: "q", bm25: { rank: null }, device: { status: "ok" as const, firstWordMs: 1, totalMs: 2, rank: null }, cloud: { status: "skipped" as const, why: "offline" as const } },
    ];
    const s = searchSummary(rows);
    expect(s.bm25).toMatchObject({ of: 3, top1: 1 });
    expect(s.bm25.mrr).toBeCloseTo(0.5);
    expect(s.device).toMatchObject({ of: 3, top1: 1 });
    expect(s.device.mrr).toBeCloseTo(0.5);
    expect(s.cloud).toMatchObject({ of: 0, mrr: null });
  });
});

describe("the summary", () => {
  const ok = (marks: number) => ({ status: "ok" as const, firstWordMs: 1000, totalMs: 2000, marks, confidence: 0.9 });
  const result = (rows: [number | "skip", number | "skip", number][]): LabResult => ({
    version: 1,
    startedAt: 0,
    finishedAt: 1,
    startedWith: { online: true, deviceReady: true },
    grading: rows.map(([d, c, ref], i) => ({
      id: `g${i}`,
      available: 3,
      referenceMarks: ref,
      device: d === "skip" ? { status: "skipped" as const, why: "no-local-model" as const } : ok(d),
      cloud: c === "skip" ? { status: "skipped" as const, why: "offline" as const } : ok(c),
    })),
    explain: [],
    hints: [],
  });

  it("measures agreement within one mark, over the items both arms marked", () => {
    const s = summarize(result([[2, 2, 2], [3, 1, 3], [0, 1, 0], ["skip", 2, 2], [1, "skip", 1]]));
    expect(s.grading.compared).toBe(3);
    expect(s.grading.agreeing).toBe(2);
    expect(s.grading.agreement).toBeCloseTo(2 / 3);
    expect(s.grading.deviceNearReference).toEqual({ of: 4, within: 4 });
  });

  it("has no agreement to show when nothing was compared", () => {
    expect(summarize(result([["skip", 2, 2]])).grading.agreement).toBeNull();
  });

  it("property: agreement is between 0 and 1, and counts only items both arms marked", () => {
    const mark = fc.oneof(fc.integer({ min: 0, max: 3 }), fc.constant("skip" as const));
    fc.assert(
      fc.property(fc.array(fc.tuple(mark, mark, fc.integer({ min: 0, max: 3 })), { maxLength: 30 }), (rows) => {
        const s = summarize(result(rows));
        const both = rows.filter(([d, c]) => d !== "skip" && c !== "skip").length;
        return s.grading.compared === both && s.grading.agreeing <= both && (s.grading.agreement === null ? both === 0 : s.grading.agreement >= 0 && s.grading.agreement <= 1);
      }),
    );
  });
});
