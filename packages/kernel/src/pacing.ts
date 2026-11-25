import { abortError, realSleep, type Sleep } from "./ratelimit";

/**
 * Pacing for cloud calls (system design 3.4): at most `maxConcurrent` calls in flight and `perMinute` starts in any
 * rolling minute, so a unit build that makes about 30 calls does not burst into 429s on the free plan. Work the learner
 * is waiting for jumps ahead of background work. Read from Remote Config, with these defaults.
 */
export interface PacingConfig {
  maxConcurrent: number;
  perMinute: number;
}

export const DEFAULT_PACING: PacingConfig = { maxConcurrent: 3, perMinute: 12 };

/** Clamp a config (from Remote Config, so untrusted) to sane whole numbers; a bad value falls back to the default. */
export function sanitizePacing(input: Partial<Record<keyof PacingConfig, unknown>> | undefined, defaults: PacingConfig = DEFAULT_PACING): PacingConfig {
  const pick = (value: unknown, fallback: number, min: number, max: number) => {
    const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
    return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.floor(n))) : fallback;
  };
  return { maxConcurrent: pick(input?.maxConcurrent, defaults.maxConcurrent, 1, 16), perMinute: pick(input?.perMinute, defaults.perMinute, 1, 600) };
}

export type Priority = "interactive" | "background";

/** What a waiting call is told: it is queued behind the pacing, and (when known) how long until a slot can open. */
export interface PacingWait {
  delayMs?: number;
}

export interface Pacer {
  /** Wait for a slot, then hold it until the returned function is called. Rejects with an AbortError if the signal fires first. */
  acquire(options?: { priority?: Priority; signal?: AbortSignal; onWait?: (wait: PacingWait | undefined) => void }): Promise<() => void>;
  /** Calls running and calls waiting, for the UI. */
  stats(): { inFlight: number; waiting: number };
}

interface Waiter {
  priority: Priority;
  seq: number;
  resolve: (release: () => void) => void;
  reject: (error: unknown) => void;
  onWait?: (wait: PacingWait | undefined) => void;
  cleanup: () => void;
}

export function createPacer(config: () => PacingConfig, deps: { now?: () => number; sleep?: Sleep } = {}): Pacer {
  const now = deps.now ?? (() => Date.now());
  const sleep = deps.sleep ?? realSleep;
  const waiters: Waiter[] = [];
  const starts: number[] = [];
  let inFlight = 0;
  let seq = 0;
  let timerAt: number | undefined;

  const next = (): Waiter | undefined => waiters.reduce<Waiter | undefined>((best, w) => (!best || (w.priority === "interactive" && best.priority !== "interactive") || (w.priority === best.priority && w.seq < best.seq) ? w : best), undefined);

  function pump() {
    const { maxConcurrent, perMinute } = sanitizePacing(config());
    for (;;) {
      const t = now();
      while (starts.length > 0 && t - starts[0]! >= 60_000) starts.shift();
      const waiter = next();
      if (!waiter) return;
      if (inFlight >= maxConcurrent) {
        // A slot opens when a running call finishes: no timer, and the wait has no known length.
        for (const w of waiters) w.onWait?.({});
        return;
      }
      if (starts.length >= perMinute) {
        const delayMs = starts[starts.length - perMinute]! + 60_000 - t;
        for (const w of waiters) w.onWait?.({ delayMs });
        const at = t + delayMs;
        if (timerAt === undefined || at < timerAt) {
          timerAt = at;
          void sleep(delayMs).then(() => {
            if (timerAt === at) timerAt = undefined;
            pump();
          }, () => {});
        }
        return;
      }
      waiters.splice(waiters.indexOf(waiter), 1);
      waiter.cleanup();
      inFlight += 1;
      starts.push(t);
      waiter.onWait?.(undefined);
      let released = false;
      waiter.resolve(() => {
        if (released) return;
        released = true;
        inFlight -= 1;
        pump();
      });
    }
  }

  return {
    acquire({ priority = "background", signal, onWait } = {}) {
      if (signal?.aborted) return Promise.reject(abortError());
      return new Promise<() => void>((resolve, reject) => {
        const onAbort = () => {
          const i = waiters.indexOf(waiter);
          if (i >= 0) waiters.splice(i, 1);
          onWait?.(undefined);
          reject(abortError());
        };
        const waiter: Waiter = {
          priority,
          seq: (seq += 1),
          resolve,
          reject,
          onWait,
          cleanup: () => signal?.removeEventListener("abort", onAbort),
        };
        signal?.addEventListener("abort", onAbort, { once: true });
        waiters.push(waiter);
        pump();
      });
    },
    stats: () => ({ inFlight, waiting: waiters.length }),
  };
}
