import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_RETRY,
  RateLimitedError,
  backoffDelay,
  createKernel,
  createTokenBucket,
  isRetryable,
  realSleep,
  withRetry,
} from "./index";
import { createFakeAdapter, httpError, testEnv } from "./testing";

const text = [{ type: "text" as const, text: "hi" }];

describe("backoffDelay", () => {
  it("uses a 2 s base, doubles, and caps at 60 s", () => {
    const top = (retry: number) => backoffDelay(retry, DEFAULT_RETRY, () => 1);
    const bottom = (retry: number) => backoffDelay(retry, DEFAULT_RETRY, () => 0);
    expect([1, 2, 3, 4, 5].map(top)).toEqual([2000, 4000, 8000, 16000, 32000]);
    expect(top(6)).toBe(60_000);
    expect(top(20)).toBe(60_000);
    // Jitter never collapses the wait to nothing: at least half the ceiling.
    expect([1, 2, 6].map(bottom)).toEqual([1000, 2000, 30_000]);
  });

  it("stays between half the ceiling and the ceiling for any random value", () => {
    for (let retry = 1; retry <= 8; retry += 1) {
      for (const r of [0, 0.25, 0.5, 0.999]) {
        const ceiling = Math.min(60_000, 2000 * 2 ** (retry - 1));
        const d = backoffDelay(retry, DEFAULT_RETRY, () => r);
        expect(d).toBeGreaterThanOrEqual(ceiling / 2);
        expect(d).toBeLessThanOrEqual(ceiling);
      }
    }
  });
});

describe("isRetryable", () => {
  it("retries 429 and 503 only", () => {
    expect(isRetryable(httpError(429))).toBe(true);
    expect(isRetryable(httpError(503))).toBe(true);
    expect(isRetryable(httpError(400))).toBe(false);
    expect(isRetryable(httpError(403))).toBe(false);
    expect(isRetryable(new Error("[GoogleGenerativeAI Error]: 429 Too Many Requests"))).toBe(true);
    expect(isRetryable(new Error("RESOURCE_EXHAUSTED"))).toBe(true);
    expect(isRetryable(new Error("model is overloaded"))).toBe(true);
    expect(isRetryable(new Error("something else"))).toBe(false);
    expect(isRetryable({ customErrorData: { status: 503 } })).toBe(true);
    expect(isRetryable(Object.assign(new Error("Aborted"), { name: "AbortError" }))).toBe(false);
  });
});

describe("withRetry", () => {
  const deps = (sleeps: number[]) => ({
    retry: DEFAULT_RETRY,
    random: () => 1,
    sleep: async (ms: number) => void sleeps.push(ms),
  });

  it("returns at once on success", async () => {
    const sleeps: number[] = [];
    expect(await withRetry(async () => "ok", deps(sleeps))).toEqual({ value: "ok", attempts: 1 });
    expect(sleeps).toEqual([]);
  });

  it("retries a 429 with growing waits and then succeeds", async () => {
    const sleeps: number[] = [];
    let n = 0;
    const result = await withRetry(async () => {
      if (++n < 4) throw httpError(429);
      return "ok";
    }, deps(sleeps));
    expect(result).toEqual({ value: "ok", attempts: 4 });
    expect(sleeps).toEqual([2000, 4000, 8000]);
  });

  it("gives up after 5 attempts with a typed error that keeps the cause", async () => {
    const sleeps: number[] = [];
    let calls = 0;
    const cause = httpError(503);
    const failure = await withRetry(async () => {
      calls += 1;
      throw cause;
    }, deps(sleeps)).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(RateLimitedError);
    expect(failure).toMatchObject({ attempts: 5, cause });
    expect(calls).toBe(5);
    expect(sleeps).toHaveLength(4);
  });

  it("does not retry other errors", async () => {
    const sleeps: number[] = [];
    let calls = 0;
    await expect(
      withRetry(async () => {
        calls += 1;
        throw httpError(400);
      }, deps(sleeps)),
    ).rejects.toMatchObject({ status: 400 });
    expect(calls).toBe(1);
  });

  it("honours a server-suggested wait but never beyond the cap", async () => {
    const sleeps: number[] = [];
    let n = 0;
    await withRetry(async () => {
      n += 1;
      if (n === 1) throw Object.assign(httpError(429), { retryAfterMs: 5000 });
      if (n === 2) throw Object.assign(httpError(429), { retryAfterMs: 999_999 });
      return "ok";
    }, deps(sleeps));
    expect(sleeps).toEqual([5000, 60_000]);
  });

  it("stops retrying when canRetry says no", async () => {
    let calls = 0;
    await expect(
      withRetry(
        async () => {
          calls += 1;
          throw httpError(429);
        },
        { ...deps([]), canRetry: () => false },
      ),
    ).rejects.toMatchObject({ status: 429 });
    expect(calls).toBe(1);
  });
});

describe("with fake timers", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("realSleep waits for the delay and rejects when aborted", async () => {
    let done = false;
    void realSleep(1000).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(999);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toBe(true);

    const controller = new AbortController();
    const pending = realSleep(60_000, controller.signal);
    const assertion = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    controller.abort();
    await assertion;
    await expect(realSleep(10, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  });

  it("a token bucket lets a burst through, then paces calls at the refill rate", async () => {
    const bucket = createTokenBucket({ capacity: 2, refillPerSecond: 0.5 }, { now: () => Date.now(), sleep: realSleep });
    const times: number[] = [];
    const start = Date.now();
    const worker = (async () => {
      for (let i = 0; i < 4; i += 1) {
        await bucket.acquire();
        times.push(Date.now() - start);
      }
    })();
    await vi.advanceTimersByTimeAsync(10_000);
    await worker;
    // Two at once, then one token every 2 s.
    expect(times).toEqual([0, 0, 2000, 4000]);
  });

  it("the Kernel retries a 429 with backoff using the real clock logic", async () => {
    let n = 0;
    const adapter = createFakeAdapter(() => (++n < 3 ? httpError(429) : "ok"));
    const kernel = createKernel({ adapter, env: () => testEnv({ device: "unavailable" }), random: () => 1, limits: { buckets: false } });
    const pending = kernel.run({ kind: "explain", parts: text });
    await vi.advanceTimersByTimeAsync(2000);
    expect(adapter.calls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(4000);
    const result = await pending;
    expect(adapter.calls).toHaveLength(3);
    expect(result.status === "done" && result.trace.attempts).toBe(3);
  });

  it("the Kernel gives up with RateLimitedError after 5 attempts", async () => {
    const adapter = createFakeAdapter(() => httpError(503));
    const kernel = createKernel({ adapter, env: () => testEnv({ device: "unavailable" }), random: () => 1, limits: { buckets: false } });
    const pending = kernel.run({ kind: "explain", parts: text });
    const assertion = expect(pending).rejects.toBeInstanceOf(RateLimitedError);
    await vi.advanceTimersByTimeAsync(2000 + 4000 + 8000 + 16000);
    await assertion;
    expect(adapter.calls).toHaveLength(5);
  });

  it("an abort during a backoff wait ends the run at once", async () => {
    const adapter = createFakeAdapter(() => httpError(429));
    const kernel = createKernel({ adapter, env: () => testEnv({ device: "unavailable" }), limits: { buckets: false } });
    const controller = new AbortController();
    const pending = kernel.run({ kind: "explain", parts: text, signal: controller.signal });
    const assertion = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    await vi.advanceTimersByTimeAsync(10);
    controller.abort();
    await assertion;
    expect(adapter.calls).toHaveLength(1);
  });

  it("does not retry once streamed text has reached the caller", async () => {
    let n = 0;
    const adapter = {
      calls: [] as unknown[],
      async generate(_req: unknown, onChunk?: (t: string) => void) {
        n += 1;
        onChunk?.("partial");
        throw httpError(503);
      },
    };
    const kernel = createKernel({ adapter, env: () => testEnv({ device: "unavailable" }), limits: { buckets: false } });
    await expect(kernel.run({ kind: "explain", parts: text }, () => {})).rejects.toMatchObject({ status: 503 });
    expect(n).toBe(1);
  });

  it("paces cloud calls per model class and leaves the device unlimited", async () => {
    const adapter = createFakeAdapter(() => "ok");
    const kernel = createKernel({
      adapter,
      env: () => testEnv({ device: "unavailable" }),
      limits: { buckets: { cloudFast: { capacity: 1, refillPerSecond: 1 } }, retry: false },
    });
    const starts: number[] = [];
    const t0 = Date.now();
    const run = async () => {
      await kernel.run({ kind: "explain", parts: text });
      starts.push(Date.now() - t0);
    };
    const all = Promise.all([run(), run(), run()]);
    await vi.advanceTimersByTimeAsync(5000);
    await all;
    expect(starts.sort((a, b) => a - b)).toEqual([0, 1000, 2000]);

    const deviceAdapter = createFakeAdapter(() => "ok", "device");
    const deviceKernel = createKernel({
      adapter: deviceAdapter,
      env: () => testEnv(),
      limits: { buckets: { cloudFast: { capacity: 1, refillPerSecond: 0.001 } }, retry: false },
    });
    await Promise.all([1, 2, 3].map(() => deviceKernel.run({ kind: "explain", parts: text })));
    expect(deviceAdapter.calls).toHaveLength(3);
  });
});
