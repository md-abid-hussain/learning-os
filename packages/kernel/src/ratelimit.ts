import type { ModelClass } from "./types";

/** System design 3.4: a token bucket per model class, and retry with backoff on 429 and 503. */

export interface BucketConfig {
  /** Largest burst. */
  capacity: number;
  /** Tokens added per second. */
  refillPerSecond: number;
}

/**
 * Advisory per-class limits for the free plan (there is no server to enforce them, so the client paces itself).
 * Remote Config can override them. The device has no limit.
 */
export const DEFAULT_BUCKETS: Partial<Record<ModelClass, BucketConfig>> = {
  cloudFast: { capacity: 6, refillPerSecond: 0.25 },
  cloudSmart: { capacity: 4, refillPerSecond: 0.15 },
  cloudTools: { capacity: 4, refillPerSecond: 0.15 },
  cloudDeep: { capacity: 2, refillPerSecond: 0.08 },
  // Speech models have the tightest free-tier limits, and a lesson makes one call per stretch of script.
  tts: { capacity: 2, refillPerSecond: 0.1 },
};

export interface RetryOptions {
  baseMs: number;
  capMs: number;
  /** Total calls, including the first. */
  maxAttempts: number;
}

export const DEFAULT_RETRY: RetryOptions = { baseMs: 2000, capMs: 60_000, maxAttempts: 5 };

export type Sleep = (ms: number, signal?: AbortSignal) => Promise<void>;

export function abortError(): Error {
  const err = new Error("Aborted");
  err.name = "AbortError";
  return err;
}

export function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === "AbortError";
}

export const realSleep: Sleep = (ms, signal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });

export interface TokenBucket {
  /** Wait until a token is free, then take it. Rejects with an AbortError if the signal fires first. */
  acquire(signal?: AbortSignal): Promise<void>;
}

export function createTokenBucket(config: BucketConfig, deps: { now: () => number; sleep: Sleep }): TokenBucket {
  let tokens = config.capacity;
  let last = deps.now();

  /** Take a token if one is free; otherwise return how long to wait for the next one. */
  function reserve(): number {
    const t = deps.now();
    tokens = Math.min(config.capacity, tokens + ((t - last) / 1000) * config.refillPerSecond);
    last = t;
    if (tokens >= 1) {
      tokens -= 1;
      return 0;
    }
    return Math.ceil(((1 - tokens) / config.refillPerSecond) * 1000);
  }

  return {
    async acquire(signal) {
      for (;;) {
        if (signal?.aborted) throw abortError();
        const wait = reserve();
        if (wait === 0) return;
        await deps.sleep(wait, signal);
      }
    },
  };
}

/** The model was too busy for every attempt. Callers park the job and tell the user. */
export class RateLimitedError extends Error {
  constructor(
    public attempts: number,
    public override cause: unknown,
  ) {
    super(`The model stayed busy after ${attempts} attempts`);
    this.name = "RateLimitedError";
  }
}

function statusOf(err: unknown): number | undefined {
  if (typeof err !== "object" || err === null) return undefined;
  const e = err as Record<string, unknown>;
  const custom = e.customErrorData as Record<string, unknown> | undefined;
  for (const value of [e.status, e.httpStatus, e.statusCode, custom?.status]) {
    if (typeof value === "number") return value;
  }
  return undefined;
}

/** 429 and 503 are retried; everything else (bad request, auth, App Check) is not. */
export function isRetryable(err: unknown): boolean {
  if (isAbortError(err)) return false;
  const status = statusOf(err);
  if (status !== undefined) return status === 429 || status === 503;
  const message = err instanceof Error ? err.message : String(err);
  return /\b(429|503)\b|RESOURCE_EXHAUSTED|UNAVAILABLE|overloaded|quota exceeded/i.test(message);
}

/** A server-suggested wait, when the error carries one. */
function retryAfterMs(err: unknown): number | undefined {
  if (typeof err !== "object" || err === null) return undefined;
  const v = (err as Record<string, unknown>).retryAfterMs;
  return typeof v === "number" && v >= 0 ? v : undefined;
}

/**
 * Exponential backoff with equal jitter: half the delay is fixed and half is random, so retries from
 * several tabs spread out but never collapse to zero. `retry` is 1 for the wait after the first failure.
 */
export function backoffDelay(retry: number, options: RetryOptions, random: () => number): number {
  const ceiling = Math.min(options.capMs, options.baseMs * 2 ** (retry - 1));
  return Math.round(ceiling / 2 + random() * (ceiling / 2));
}

export interface RetryDeps {
  retry: RetryOptions;
  random: () => number;
  sleep: Sleep;
  signal?: AbortSignal;
  /** Return false to stop retrying, for example once streamed text has already reached the user. */
  canRetry?: () => boolean;
  onRetry?: (info: { attempt: number; delayMs: number; error: unknown }) => void;
}

export async function withRetry<T>(fn: (attempt: number) => Promise<T>, deps: RetryDeps): Promise<{ value: T; attempts: number }> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return { value: await fn(attempt), attempts: attempt };
    } catch (error) {
      if (!isRetryable(error) || deps.canRetry?.() === false) throw error;
      if (attempt >= deps.retry.maxAttempts) throw new RateLimitedError(attempt, error);
      const suggested = retryAfterMs(error);
      const delayMs = Math.min(deps.retry.capMs, suggested ?? backoffDelay(attempt, deps.retry, deps.random));
      deps.onRetry?.({ attempt, delayMs, error });
      await deps.sleep(delayMs, deps.signal);
    }
  }
}
