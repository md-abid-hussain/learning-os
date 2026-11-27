import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_PACING, createKernel, createPacer, sanitizePacing, type Priority } from "./index";
import { createFakeAdapter, httpError, testEnv } from "./testing";

const text = [{ type: "text" as const, text: "hi" }];

describe("sanitizePacing", () => {
  it("takes good numbers, clamps wild ones and falls back on junk", () => {
    expect(sanitizePacing({ maxConcurrent: "2", perMinute: 30 })).toEqual({ maxConcurrent: 2, perMinute: 30, interactiveReserve: 1 });
    expect(sanitizePacing({ maxConcurrent: 0, perMinute: 99_999 })).toEqual({ maxConcurrent: 1, perMinute: 600, interactiveReserve: 0 });
    expect(sanitizePacing({ maxConcurrent: 8, perMinute: 60, interactiveReserve: "3" })).toEqual({ maxConcurrent: 8, perMinute: 60, interactiveReserve: 3 });
    expect(DEFAULT_PACING).toEqual({ maxConcurrent: 8, perMinute: 60, interactiveReserve: 2 });
    expect(sanitizePacing({ maxConcurrent: "lots", perMinute: null })).toEqual(DEFAULT_PACING);
    expect(sanitizePacing(undefined)).toEqual(DEFAULT_PACING);
  });
});

describe("pacer", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  /** Run jobs of the given durations through a pacer; return when each started and the peak in flight. */
  async function simulate(config: { maxConcurrent: number; perMinute: number }, jobs: { ms: number; priority: Priority }[]) {
    const pacer = createPacer(() => config);
    const t0 = Date.now();
    const starts: number[] = [];
    let running = 0;
    let peak = 0;
    const all = jobs.map(async (job) => {
      const release = await pacer.acquire({ priority: job.priority });
      starts.push(Date.now() - t0);
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, job.ms));
      running -= 1;
      release();
    });
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    await Promise.all(all);
    return { starts, peak };
  }

  it("property: never more than maxConcurrent in flight, never more than perMinute starts in a rolling minute, and every call runs", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 4 }),
        fc.integer({ min: 1, max: 8 }),
        fc.array(fc.record({ ms: fc.integer({ min: 0, max: 20_000 }), priority: fc.constantFrom<Priority>("interactive", "background") }), { minLength: 1, maxLength: 25 }),
        async (maxConcurrent, perMinute, jobs) => {
          const { starts, peak } = await simulate({ maxConcurrent, perMinute }, jobs);
          expect(starts).toHaveLength(jobs.length);
          expect(peak).toBeLessThanOrEqual(maxConcurrent);
          const times = [...starts].sort((a, b) => a - b);
          for (let i = 0; i + perMinute < times.length; i += 1) expect(times[i + perMinute]! - times[i]!).toBeGreaterThanOrEqual(60_000);
        },
      ),
      { numRuns: 60 },
    );
  });

  it("property: background never holds the reserved slots, keeps one slot while it waits, and every call runs, in any group mix", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 2, max: 8 }),
        fc.integer({ min: 0, max: 7 }),
        fc.array(fc.record({ ms: fc.integer({ min: 1, max: 5_000 }), priority: fc.constantFrom<Priority>("interactive", "background"), group: fc.constantFrom("a", "b", "c") }), { minLength: 1, maxLength: 30 }),
        async (maxConcurrent, reserve, jobs) => {
          const cfg = sanitizePacing({ maxConcurrent, perMinute: 600, interactiveReserve: reserve });
          const pacer = createPacer(() => cfg);
          let background = 0;
          let peakBackground = 0;
          let done = 0;
          const all = jobs.map(async (job) => {
            const release = await pacer.acquire({ priority: job.priority, group: job.group });
            if (job.priority === "background") peakBackground = Math.max(peakBackground, (background += 1));
            await new Promise((r) => setTimeout(r, job.ms));
            if (job.priority === "background") background -= 1;
            done += 1;
            release();
          });
          await vi.advanceTimersByTimeAsync(60 * 60_000);
          await Promise.all(all);
          expect(done).toBe(jobs.length);
          expect(peakBackground).toBeLessThanOrEqual(Math.max(1, cfg.maxConcurrent - cfg.interactiveReserve));
        },
      ),
      { numRuns: 60 },
    );
  });

  it("keeps the reserved slots free for the learner: a question starts at once while builds fill the rest", async () => {
    const pacer = createPacer(() => ({ maxConcurrent: 4, perMinute: 600, interactiveReserve: 2 }));
    const started: string[] = [];
    for (let i = 0; i < 5; i++) void pacer.acquire({ priority: "background", group: "build" }).then(() => started.push(`b${i}`));
    await vi.advanceTimersByTimeAsync(0);
    expect(started).toEqual(["b0", "b1"]);
    void pacer.acquire({ priority: "interactive" }).then(() => started.push("question"));
    await vi.advanceTimersByTimeAsync(0);
    expect(started).toContain("question");
  });

  it("never lets background drop to zero: a flood of questions still leaves one slot to a waiting build", async () => {
    const pacer = createPacer(() => ({ maxConcurrent: 3, perMinute: 600, interactiveReserve: 2 }));
    const started: string[] = [];
    const held = await Promise.all([0, 1, 2].map(() => pacer.acquire({ priority: "interactive" })));
    void pacer.acquire({ priority: "background", group: "build" }).then(() => started.push("build"));
    for (let i = 0; i < 3; i++) void pacer.acquire({ priority: "interactive" }).then(() => started.push(`q${i}`));
    held[0]!();
    await vi.advanceTimersByTimeAsync(0);
    expect(started).toEqual(["build"]);
    held[1]!();
    await vi.advanceTimersByTimeAsync(0);
    expect(started).toEqual(["build", "q0"]);
  });

  it("builds take turns slot by slot: a second build gets the next slots, not the first build's queue", async () => {
    const pacer = createPacer(() => ({ maxConcurrent: 4, perMinute: 600, interactiveReserve: 0 }));
    const releases: Array<() => void> = [];
    const order: string[] = [];
    for (let i = 0; i < 4; i++) releases.push(await pacer.acquire({ group: "big" }));
    for (let i = 0; i < 4; i++) void pacer.acquire({ group: "big" }).then((r) => (order.push("big"), releases.push(r)));
    for (let i = 0; i < 4; i++) void pacer.acquire({ group: "small" }).then((r) => (order.push("small"), releases.push(r)));
    for (let i = 0; i < 4; i++) {
      releases.shift()!();
      await vi.advanceTimersByTimeAsync(0);
    }
    // Four slots freed by the big build: the small one gets them until both hold two, then each keeps two.
    expect(order).toEqual(["small", "small", "big", "big"]);
  });

  it("tells a waiting build why: the learner's questions go first, or other builds take turns", async () => {
    const pacer = createPacer(() => ({ maxConcurrent: 2, perMinute: 600, interactiveReserve: 1 }));
    await pacer.acquire({ priority: "interactive" });
    await pacer.acquire({ priority: "background", group: "a" });
    const a: unknown[] = [];
    const b: unknown[] = [];
    void pacer.acquire({ group: "a", onWait: (w) => a.push(w) });
    expect(a.at(-1)).toEqual({ cause: "interactive", ahead: 1 });
    void pacer.acquire({ group: "b", onWait: (w) => b.push(w) });
    expect(b.at(-1)).toEqual({ cause: "interactive", ahead: 1 });
    const quiet = createPacer(() => ({ maxConcurrent: 1, perMinute: 600, interactiveReserve: 0 }));
    await quiet.acquire({ group: "a" });
    const c: unknown[] = [];
    void quiet.acquire({ group: "b", onWait: (w) => c.push(w) });
    expect(c.at(-1)).toEqual({ cause: "shared", ahead: 1 });
    const rate = createPacer(() => ({ maxConcurrent: 5, perMinute: 1 }));
    (await rate.acquire())();
    const d: unknown[] = [];
    void rate.acquire({ onWait: (w) => d.push(w) });
    expect(d[0]).toEqual({ delayMs: 60_000, cause: "rate" });
  });

  it("lets interactive work jump ahead of background work that is already waiting", async () => {
    const pacer = createPacer(() => ({ maxConcurrent: 1, perMinute: 100 }));
    const order: string[] = [];
    const first = await pacer.acquire();
    const background = pacer.acquire({ priority: "background" }).then((release) => (order.push("background"), release()));
    const background2 = pacer.acquire({ priority: "background" }).then((release) => (order.push("background 2"), release()));
    const interactive = pacer.acquire({ priority: "interactive" }).then((release) => (order.push("interactive"), release()));
    first();
    await Promise.all([background, background2, interactive]);
    expect(order).toEqual(["interactive", "background", "background 2"]);
  });

  it("tells a waiting call how long to wait, and clears it when the call starts", async () => {
    const pacer = createPacer(() => ({ maxConcurrent: 5, perMinute: 1 }));
    (await pacer.acquire())();
    const waits: (number | undefined | "open")[] = [];
    const pending = pacer.acquire({ onWait: (w) => waits.push(w === undefined ? "open" : w.delayMs) });
    expect(waits[0]).toBe(60_000);
    await vi.advanceTimersByTimeAsync(60_000);
    (await pending)();
    expect(waits.at(-1)).toBe("open");
  });

  it("an aborted waiter leaves the queue and never takes a slot", async () => {
    const pacer = createPacer(() => ({ maxConcurrent: 1, perMinute: 100 }));
    const held = await pacer.acquire();
    const controller = new AbortController();
    const waiting = pacer.acquire({ signal: controller.signal });
    const assertion = expect(waiting).rejects.toMatchObject({ name: "AbortError" });
    controller.abort();
    await assertion;
    expect(pacer.stats()).toEqual({ inFlight: 1, waiting: 0 });
    held();
    expect(pacer.stats()).toEqual({ inFlight: 0, waiting: 0 });
    await expect(pacer.acquire({ signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
  });

  it("a release is idempotent and a lowered limit takes effect on the next call", async () => {
    let limit = { maxConcurrent: 3, perMinute: 100 };
    const pacer = createPacer(() => limit);
    const a = await pacer.acquire();
    a();
    a();
    expect(pacer.stats().inFlight).toBe(0);
    limit = { maxConcurrent: 1, perMinute: 100 };
    const b = await pacer.acquire();
    let second = false;
    const c = pacer.acquire().then((r) => ((second = true), r));
    await vi.advanceTimersByTimeAsync(10);
    expect(second).toBe(false);
    b();
    (await c)();
  });
});

describe("the Kernel with pacing", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const background = { kind: "pack.section" as const, urgency: "background" as const, needs: ["long-output" as const] };

  it("spreads a burst of background calls over the minute instead of sending them all at once", async () => {
    const adapter = createFakeAdapter(() => "ok");
    const kernel = createKernel({ adapter, env: () => testEnv({ device: "unavailable" }), limits: { buckets: false, retry: false }, pacing: () => ({ maxConcurrent: 10, perMinute: 2 }) });
    const runs = Promise.all([1, 2, 3, 4].map(() => kernel.run({ ...background, parts: text })));
    await vi.advanceTimersByTimeAsync(0);
    expect(adapter.calls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(adapter.calls).toHaveLength(4);
    await runs;
  });

  it("lets a learner's question go before queued background calls", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const adapter = createFakeAdapter(async (req) => {
      if (adapter.calls.length === 1) await gate;
      return "ok";
    });
    const kernel = createKernel({ adapter, env: () => testEnv({ device: "unavailable" }), limits: { buckets: false, retry: false }, pacing: () => ({ maxConcurrent: 1, perMinute: 100 }) });
    const label = (t: string) => [{ type: "text" as const, text: t }];
    const first = kernel.run({ ...background, parts: label("first") });
    const second = kernel.run({ ...background, parts: label("second") });
    const third = kernel.run({ ...background, parts: label("third") });
    const question = kernel.run({ kind: "explain", urgency: "interactive", parts: label("question") });
    release();
    await Promise.all([first, second, third, question]);
    expect(adapter.calls.map((c) => (c.parts[0] as { text: string }).text)).toEqual(["first", "question", "second", "third"]);
  });

  it("reports the wait to the task: a retry backoff, then the limiter, then nothing", async () => {
    let n = 0;
    const adapter = createFakeAdapter(() => (++n === 1 ? httpError(500, "high demand") : "ok"));
    const kernel = createKernel({ adapter, env: () => testEnv({ device: "unavailable" }), random: () => 1, limits: { buckets: false }, pacing: () => ({ maxConcurrent: 1, perMinute: 1 }) });
    const waits: unknown[] = [];
    const run = kernel.run({ ...background, parts: text, onWait: (w) => waits.push(w) });
    await vi.advanceTimersByTimeAsync(0);
    expect(waits).toContainEqual({ reason: "retry", delayMs: 2000 });
    // The retry is a second start in the same minute, so it waits for the limiter.
    await vi.advanceTimersByTimeAsync(2000);
    expect(waits.at(-1)).toEqual({ reason: "pacing", delayMs: 58_000, cause: "rate" });
    await vi.advanceTimersByTimeAsync(58_000);
    await run;
    expect(waits.at(-1)).toBeUndefined();
  });

  it("an abort while queued behind the limiter ends the run without calling the model", async () => {
    const adapter = createFakeAdapter(() => "ok");
    const kernel = createKernel({ adapter, env: () => testEnv({ device: "unavailable" }), limits: { buckets: false, retry: false }, pacing: () => ({ maxConcurrent: 1, perMinute: 1 }) });
    await kernel.run({ kind: "explain", parts: text });
    const controller = new AbortController();
    const queued = kernel.run({ kind: "explain", parts: text, signal: controller.signal });
    const assertion = expect(queued).rejects.toMatchObject({ name: "AbortError" });
    await vi.advanceTimersByTimeAsync(1000);
    controller.abort();
    await assertion;
    expect(adapter.calls).toHaveLength(1);
  });
});
