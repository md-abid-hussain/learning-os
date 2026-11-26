import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_RETRY,
  RateLimitedError,
  backoffDelay,
  createKernel,
  createTokenBucket,
  isRetryable,
  retryAfterMs,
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
  it("does not retry a daily quota", () => {
    expect(isRetryable(httpError(429, "Quota exceeded for metric generate_content_free_tier_requests_per_day"))).toBe(false);
    expect(isRetryable(httpError(429, "Quota exceeded: limit 50 per day"))).toBe(false);
    expect(isRetryable(httpError(429, "Resource exhausted, retry in 12s"))).toBe(true);
  });

  it("retries busy and server errors, and a dropped connection", () => {
    for (const status of [429, 500, 502, 503, 504]) expect(isRetryable(httpError(status))).toBe(true);
    expect(isRetryable(new Error("The model is experiencing high demand. Please try again later."))).toBe(true);
    expect(isRetryable(new TypeError("Failed to fetch"))).toBe(true);
    expect(isRetryable(new Error("AI: error fetching from https://x (fetch-error)"))).toBe(true);
    // A status written only in the message (no status field) is read, and only as a whole number.
    expect(isRetryable(new Error("AI: Error fetching from https://x: Fetch server returned an HTTP error status. HTTP status: 503. (AI/fetch-error)"))).toBe(true);
    expect(isRetryable(new Error("HTTP status: 500"))).toBe(true);
    expect(isRetryable(new Error("HTTP status: 4290"))).toBe(false);
    // Not a status code: a token count.
    expect(isRetryable(new Error("prompt had 15000 tokens"))).toBe(false);
  });

  it("never retries a bad request, App Check, sign-in, a missing model or our own schema errors", () => {
    for (const status of [400, 401, 403, 404, 422]) expect(isRetryable(httpError(status))).toBe(false);
    expect(isRetryable(httpError(403, "App Check token is invalid"))).toBe(false);
    expect(isRetryable(new Error("The model returned text that does not match the schema"))).toBe(false);
    // A status wins over wording: a 400 that mentions "unavailable" is still a 400.
    expect(isRetryable(httpError(400, "feature unavailable"))).toBe(false);
  });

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

  it("gives up after 4 attempts with a typed error that keeps the cause", async () => {
    const sleeps: number[] = [];
    let calls = 0;
    const cause = httpError(503);
    const failure = await withRetry(async () => {
      calls += 1;
      throw cause;
    }, deps(sleeps)).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(RateLimitedError);
    expect(failure).toMatchObject({ attempts: 4, cause });
    expect(calls).toBe(4);
    expect(sleeps).toHaveLength(3);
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

  it("reads a Retry-After header (seconds or date), RetryInfo, and 'retry in' wording", () => {
    expect(retryAfterMs(Object.assign(httpError(429), { headers: new Headers({ "Retry-After": "7" }) }))).toBe(7000);
    expect(retryAfterMs(Object.assign(httpError(429), { headers: { "retry-after": "3" } }))).toBe(3000);
    expect(retryAfterMs(Object.assign(httpError(503), { headers: { "retry-after": "Wed, 21 Oct 2026 07:28:10 GMT" } }), Date.parse("Wed, 21 Oct 2026 07:28:00 GMT"))).toBe(10_000);
    expect(retryAfterMs({ customErrorData: { errorDetails: [{ "@type": "RetryInfo", retryDelay: "12.5s" }] } })).toBe(12_500);
    expect(retryAfterMs(new Error("Quota exceeded. Please retry in 12.3s."))).toBe(12_300);
    expect(retryAfterMs(httpError(500))).toBeUndefined();
  });

  it("waits the server's Retry-After instead of the backoff", async () => {
    const sleeps: number[] = [];
    let n = 0;
    await withRetry(async () => {
      if (++n === 1) throw Object.assign(httpError(429), { headers: { "retry-after": "5" } });
      return "ok";
    }, deps(sleeps));
    expect(sleeps).toEqual([5000]);
  });

  it("never retries once the signal is aborted, even for a retryable error", async () => {
    const controller = new AbortController();
    let calls = 0;
    await expect(
      withRetry(
        async () => {
          calls += 1;
          controller.abort();
          throw httpError(503);
        },
        { ...deps([]), signal: controller.signal },
      ),
    ).rejects.toMatchObject({ status: 503 });
    expect(calls).toBe(1);
  });

  it("property: waits stay within the cap, never shrink below half the previous ceiling, and the call count never exceeds the cap", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 6 }),
        fc.integer({ min: 100, max: 5000 }),
        fc.integer({ min: 1000, max: 120_000 }),
        fc.array(fc.double({ min: 0, max: 1, noNaN: true }), { minLength: 8, maxLength: 8 }),
        fc.constantFrom(429, 500, 503),
        async (maxAttempts, baseMs, capMs, randoms, status) => {
          const retry = { baseMs, capMs, maxAttempts };
          const sleeps: number[] = [];
          let calls = 0;
          let r = 0;
          await withRetry(
            async () => {
              calls += 1;
              throw httpError(status);
            },
            { retry, random: () => randoms[r++ % randoms.length]!, sleep: async (ms: number) => void sleeps.push(ms) },
          ).catch(() => undefined);
          expect(calls).toBe(maxAttempts);
          expect(sleeps).toHaveLength(maxAttempts - 1);
          sleeps.forEach((ms, i) => {
            const ceiling = Math.min(capMs, baseMs * 2 ** i);
            expect(ms).toBeGreaterThanOrEqual(Math.floor(ceiling / 2));
            expect(ms).toBeLessThanOrEqual(capMs);
          });
        },
      ),
      { numRuns: 100 },
    );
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

  it("records the retries in the trace, and retries a 500 'high demand'", async () => {
    let n = 0;
    const adapter = createFakeAdapter(() => (++n < 3 ? httpError(500, "The model is experiencing high demand") : "ok"));
    const kernel = createKernel({ adapter, env: () => testEnv({ device: "unavailable" }), random: () => 1, limits: { buckets: false } });
    const pending = kernel.run({ kind: "explain", parts: text });
    await vi.advanceTimersByTimeAsync(6000);
    const result = await pending;
    expect(result.status === "done" && result.trace.retries).toEqual({ count: 2, waitedMs: 6000 });
    const clean = createKernel({ adapter: createFakeAdapter(() => "ok"), env: () => testEnv({ device: "unavailable" }), limits: { buckets: false } });
    const first = await clean.run({ kind: "explain", parts: text });
    expect(first.status === "done" && first.trace.retries).toBeUndefined();
  });

  it("does not retry a 403 (App Check) or a 400", async () => {
    for (const status of [400, 403]) {
      const adapter = createFakeAdapter(() => httpError(status));
      const kernel = createKernel({ adapter, env: () => testEnv({ device: "unavailable" }), limits: { buckets: false } });
      await expect(kernel.run({ kind: "explain", parts: text })).rejects.toMatchObject({ status });
      expect(adapter.calls).toHaveLength(1);
    }
  });

  it("retries a dropped connection, but leaves device failures alone", async () => {
    let n = 0;
    const adapter = createFakeAdapter(() => (++n < 2 ? new TypeError("Failed to fetch") : "ok"));
    const kernel = createKernel({ adapter, env: () => testEnv({ device: "unavailable" }), random: () => 1, limits: { buckets: false } });
    const pending = kernel.run({ kind: "explain", parts: text });
    await vi.advanceTimersByTimeAsync(2000);
    await pending;
    expect(adapter.calls).toHaveLength(2);

    const device = createFakeAdapter(() => httpError(503), "device");
    const deviceKernel = createKernel({ adapter: device, env: () => testEnv(), limits: { buckets: false }, firstWordLimitMs: 60_000 });
    await expect(deviceKernel.run({ kind: "explain", parts: text })).rejects.toMatchObject({ status: 503 });
    expect(device.calls).toHaveLength(1);
  });

  it("an already-aborted request is never sent", async () => {
    const adapter = createFakeAdapter(() => httpError(429));
    const kernel = createKernel({ adapter, env: () => testEnv({ device: "unavailable" }), limits: { buckets: false } });
    const controller = new AbortController();
    controller.abort();
    await expect(kernel.run({ kind: "explain", parts: text, signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(adapter.calls).toHaveLength(0);
  });

  it("the Kernel gives up with RateLimitedError after 4 attempts", async () => {
    const adapter = createFakeAdapter(() => httpError(503));
    const kernel = createKernel({ adapter, env: () => testEnv({ device: "unavailable" }), random: () => 1, limits: { buckets: false } });
    const pending = kernel.run({ kind: "explain", parts: text });
    const assertion = expect(pending).rejects.toBeInstanceOf(RateLimitedError);
    await vi.advanceTimersByTimeAsync(2000 + 4000 + 8000);
    await assertion;
    expect(adapter.calls).toHaveLength(4);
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
