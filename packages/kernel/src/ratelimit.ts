import type { CloudErrorClass, ModelClass } from "./types";

/** System design 3.4: a token bucket per model class, and retry with backoff on 429, 500 and 503 and the like. */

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
  // A 30-concept deep build must not be paced for many minutes: 4 calls at once, then one every 6 s (10 a minute, as the pacer allows).
  cloudDeep: { capacity: 4, refillPerSecond: 0.17 },
  // Speech models have the tightest free-tier limits, and a lesson makes one call per stretch of script.
  tts: { capacity: 2, refillPerSecond: 0.1 },
};

export interface RetryOptions {
  baseMs: number;
  capMs: number;
  /** Total calls, including the first. */
  maxAttempts: number;
}

/** Without a first word after this long, a cloud call that could be answered on the device counts as failed. */
export const CLOUD_FIRST_WORD_LIMIT_MS = 20_000;
/** The retry allowance of a cloud call that has the device to fall back to: one more try, waiting at most 4 s, then the device. */
export const FALLBACK_RETRY = { maxAttempts: 2, capMs: 4_000 } as const;

/** A cloud call gave no first word in time. Not retried: the device answers instead. */
export class CloudTimeout extends Error {
  constructor() {
    super("The cloud did not start answering in time");
    this.name = "CloudTimeout";
  }
}

export const DEFAULT_RETRY: RetryOptions = { baseMs: 2000, capMs: 60_000, maxAttempts: 4 };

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

/** Statuses that mean "try again shortly": too many requests, a server error, a busy or timed-out gateway. */
const TRANSIENT_STATUS = new Set([429, 500, 502, 503, 504]);

export const DAILY_QUOTA = /per[\s_-]?day|daily/i;

const TRANSIENT_MESSAGE =
  /\b(429|500|502|503|504)\b|RESOURCE_EXHAUSTED|UNAVAILABLE|DEADLINE_EXCEEDED|INTERNAL|high demand|overloaded|quota exceeded|too many requests|fetch-error|failed to fetch|networkerror|network error|load failed|ECONNRESET|ETIMEDOUT/i;

/**
 * Transient failures are retried: 429, 500, 502, 503 and 504, "high demand", and a dropped connection. Everything else
 * is not: a 400 (bad request or a schema the model refused), a 401 or 403 (sign-in, App Check) or a 404 will give the
 * same answer next time, and an aborted request was cancelled on purpose.
 */
export function isRetryable(err: unknown): boolean {
  if (isAbortError(err) || err instanceof CloudTimeout) return false;
  // A daily quota does not come back in a few seconds: retrying only burns attempts.
  if (DAILY_QUOTA.test(err instanceof Error ? err.message : String(err))) return false;
  const status = statusOf(err);
  if (status !== undefined) return TRANSIENT_STATUS.has(status);
  const message = err instanceof Error ? err.message : String(err);
  return TRANSIENT_MESSAGE.test(message);
}

/**
 * What kind of failure a cloud call ended in, for the trace and the choice to answer on the device instead: a sign-in or
 * App Check refusal (401, 403), a quota (429, "per day", RESOURCE_EXHAUSTED), a server error (5xx), a dropped connection, a
 * model that stayed busy through the retries, or anything else. Never carries the message or the request.
 */
export function classifyCloudError(err: unknown): CloudErrorClass {
  if (err instanceof RateLimitedError) return "busy";
  if (err instanceof CloudTimeout) return "timeout";
  const message = err instanceof Error ? err.message : String(err);
  const status = statusOf(err);
  if (status === 401 || status === 403 || /app[\s_-]?check|permission[\s_-]?denied|unauthenticated|api key|forbidden/i.test(message)) return "auth";
  if (status === 429 || DAILY_QUOTA.test(message) || /RESOURCE_EXHAUSTED|quota/i.test(message)) return "quota";
  if (status !== undefined && status >= 500) return "server";
  if (/fetch-error|failed to fetch|networkerror|network error|load failed|ECONNRESET|ETIMEDOUT|offline/i.test(message)) return "network";
  if (/(500|502|503|504)|UNAVAILABLE|INTERNAL|DEADLINE_EXCEEDED|overloaded|high demand/i.test(message)) return "server";
  return "other";
}

function headerValue(headers: unknown, name: string): string | undefined {
  if (typeof headers !== "object" || headers === null) return undefined;
  const h = headers as { get?: (n: string) => unknown } & Record<string, unknown>;
  const raw = typeof h.get === "function" ? h.get(name) : (h[name] ?? h[name.toLowerCase()]);
  return typeof raw === "string" || typeof raw === "number" ? String(raw) : undefined;
}

/** "12", "12s" and "1.5s" (the API's RetryInfo format) in seconds, or an HTTP date, as milliseconds from `nowMs`. */
function parseDelay(value: string, nowMs: number): number | undefined {
  const seconds = /^\s*(\d+(?:\.\d+)?)\s*s?\s*$/i.exec(value);
  if (seconds) return Math.round(Number(seconds[1]) * 1000);
  const date = Date.parse(value);
  return Number.isNaN(date) ? undefined : Math.max(0, date - nowMs);
}

/** A server-suggested wait, when the error carries one: `retryAfterMs`, a `Retry-After` header, RetryInfo, or "retry in 12s". */
export function retryAfterMs(err: unknown, nowMs: number = Date.now()): number | undefined {
  if (typeof err !== "object" || err === null) return undefined;
  const e = err as Record<string, unknown>;
  if (typeof e.retryAfterMs === "number" && e.retryAfterMs >= 0) return e.retryAfterMs;
  const custom = e.customErrorData as Record<string, unknown> | undefined;
  const candidates: unknown[] = [
    headerValue(e.headers, "retry-after"),
    headerValue((e.response as Record<string, unknown> | undefined)?.headers, "retry-after"),
    headerValue(custom?.headers, "retry-after"),
  ];
  const details = custom?.errorDetails ?? e.errorDetails;
  if (Array.isArray(details)) {
    for (const d of details) {
      if (typeof d === "object" && d !== null && typeof (d as Record<string, unknown>).retryDelay === "string") candidates.push((d as Record<string, unknown>).retryDelay);
    }
  }
  for (const c of candidates) {
    if (typeof c !== "string") continue;
    const ms = parseDelay(c, nowMs);
    if (ms !== undefined) return ms;
  }
  const message = err instanceof Error ? err.message : "";
  const hint = /retry (?:in|after) (\d+(?:\.\d+)?)\s*(ms|s|sec|seconds?)?/i.exec(message);
  if (hint) return Math.round(Number(hint[1]) * (hint[2]?.toLowerCase() === "ms" ? 1 : 1000));
  return undefined;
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
  /** Current time, to read an HTTP-date `Retry-After`. Defaults to `Date.now`. */
  now?: () => number;
}

export async function withRetry<T>(fn: (attempt: number) => Promise<T>, deps: RetryDeps): Promise<{ value: T; attempts: number }> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return { value: await fn(attempt), attempts: attempt };
    } catch (error) {
      // A cancelled request is never sent again, whatever error it died with.
      if (deps.signal?.aborted || !isRetryable(error) || deps.canRetry?.() === false) throw error;
      if (attempt >= deps.retry.maxAttempts) throw new RateLimitedError(attempt, error);
      const suggested = retryAfterMs(error, deps.now?.());
      const delayMs = Math.min(deps.retry.capMs, suggested ?? backoffDelay(attempt, deps.retry, deps.random));
      deps.onRetry?.({ attempt, delayMs, error });
      await deps.sleep(delayMs, deps.signal);
    }
  }
}

const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/**
 * A bucket or retry config is data (Remote Config can send it): a capacity under 1 or a refill rate of 0 would make a
 * call wait for ever. A bad entry falls back to that class's default (none: no limit); a class left out has no limit.
 */
export function sanitizeBuckets(input: Partial<Record<ModelClass, BucketConfig>> | undefined): Partial<Record<ModelClass, BucketConfig>> {
  if (!input) return DEFAULT_BUCKETS;
  const out: Partial<Record<ModelClass, BucketConfig>> = {};
  for (const key of Object.keys(input) as ModelClass[]) {
    const c = input[key];
    if (!c) continue;
    if (finite(c.capacity) && finite(c.refillPerSecond) && c.capacity >= 1 && c.refillPerSecond > 0) out[key] = { capacity: Math.floor(c.capacity), refillPerSecond: c.refillPerSecond };
    else if (DEFAULT_BUCKETS[key]) out[key] = DEFAULT_BUCKETS[key];
  }
  return out;
}

export function sanitizeRetry(input: Partial<RetryOptions> | undefined): RetryOptions {
  const pick = (v: unknown, fallback: number, min: number) => (finite(v) && v >= min ? v : fallback);
  return {
    baseMs: pick(input?.baseMs, DEFAULT_RETRY.baseMs, 0),
    capMs: pick(input?.capMs, DEFAULT_RETRY.capMs, 0),
    maxAttempts: Math.floor(pick(input?.maxAttempts, DEFAULT_RETRY.maxAttempts, 1)),
  };
}
