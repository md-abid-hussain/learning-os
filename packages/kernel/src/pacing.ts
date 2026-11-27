import { abortError, realSleep, type Sleep } from "./ratelimit";

/**
 * Pacing for cloud calls (system design 3.4): at most `maxConcurrent` calls in flight and `perMinute` starts in any
 * rolling minute, so builds do not burst into 429s. Read from Remote Config, with these defaults.
 *
 * Sharing the slots (C14):
 * - `interactiveReserve` slots are kept for what the learner is waiting for: background work uses at most the rest.
 * - Background work never drops to zero while it is waiting: with two or more slots, the last free one goes to it when it
 *   has nothing running.
 * - Background calls take turns by group (one build is one group): the next slot goes to the group with the fewest calls
 *   running, then to the one that started least recently, so one big build does not hold every slot.
 * - Otherwise what the learner is waiting for goes first.
 */
export interface PacingConfig {
  maxConcurrent: number;
  perMinute: number;
  /** Slots background work leaves free for interactive calls. Default 2, at most `maxConcurrent - 1`. */
  interactiveReserve?: number;
}

export const DEFAULT_PACING: Required<PacingConfig> = { maxConcurrent: 8, perMinute: 60, interactiveReserve: 2 };

/** Clamp a config (from Remote Config, so untrusted) to sane whole numbers; a bad value falls back to the default. */
export function sanitizePacing(input: Partial<Record<keyof PacingConfig, unknown>> | undefined, defaults: PacingConfig = DEFAULT_PACING): Required<PacingConfig> {
  const pick = (value: unknown, fallback: number, min: number, max: number) => {
    const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
    return Math.min(max, Math.max(min, Math.floor(Number.isFinite(n) ? n : fallback)));
  };
  const maxConcurrent = pick(input?.maxConcurrent, defaults.maxConcurrent, 1, 16);
  return {
    maxConcurrent,
    perMinute: pick(input?.perMinute, defaults.perMinute, 1, 600),
    interactiveReserve: pick(input?.interactiveReserve, defaults.interactiveReserve ?? DEFAULT_PACING.interactiveReserve, 0, maxConcurrent - 1),
  };
}

export type Priority = "interactive" | "background";

/**
 * What a waiting call is told: how long until a slot can open (when known) and why it waits. `rate`: the per-minute limit;
 * `interactive`: `ahead` calls the learner is waiting for go first; `shared`: it takes turns with `ahead` other groups (builds).
 */
export interface PacingWait {
  delayMs?: number;
  cause?: "rate" | "interactive" | "shared";
  ahead?: number;
}

export interface Pacer {
  /** Wait for a slot, then hold it until the returned function is called. Rejects with an AbortError if the signal fires first. */
  acquire(options?: { priority?: Priority; group?: string; signal?: AbortSignal; onWait?: (wait: PacingWait | undefined) => void }): Promise<() => void>;
  /** Calls running and calls waiting, for the UI. */
  stats(): { inFlight: number; waiting: number };
}

interface Waiter {
  priority: Priority;
  group: string;
  seq: number;
  resolve: (release: () => void) => void;
  reject: (error: unknown) => void;
  onWait?: (wait: PacingWait | undefined) => void;
  cleanup: () => void;
}

interface Slot {
  priority: Priority;
  group: string;
}

export function createPacer(config: () => PacingConfig, deps: { now?: () => number; sleep?: Sleep } = {}): Pacer {
  const now = deps.now ?? (() => Date.now());
  const sleep = deps.sleep ?? realSleep;
  const waiters: Waiter[] = [];
  const starts: number[] = [];
  const running = new Set<Slot>();
  /** The order in which groups last started a call: the group that waited longest goes next. */
  const lastStart = new Map<string, number>();
  let startCount = 0;
  let seq = 0;
  let timerAt: number | undefined;

  const count = (pred: (s: Slot) => boolean) => [...running].filter(pred).length;

  /** The background waiter whose turn it is: fewest calls running in its group, then the group that started least recently, then the oldest. */
  function nextBackground(): Waiter | undefined {
    let best: { w: Waiter; inGroup: number; last: number } | undefined;
    for (const w of waiters) {
      if (w.priority !== "background") continue;
      const inGroup = count((s) => s.group === w.group);
      const last = lastStart.get(w.group) ?? -1;
      if (!best || inGroup < best.inGroup || (inGroup === best.inGroup && (last < best.last || (last === best.last && w.seq < best.w.seq)))) best = { w, inGroup, last };
    }
    return best?.w;
  }

  /** Why each waiter is still waiting for a slot (a rate wait is told with its delay instead). */
  function tellSlotWaits() {
    const interactive = count((s) => s.priority === "interactive") + waiters.filter((w) => w.priority === "interactive").length;
    const groups = new Set([...[...running].filter((s) => s.priority === "background").map((s) => s.group), ...waiters.filter((w) => w.priority === "background").map((w) => w.group)]);
    for (const w of waiters) {
      if (w.priority === "interactive") w.onWait?.({});
      else if (interactive > 0) w.onWait?.({ cause: "interactive", ahead: interactive });
      else if (groups.size > 1) w.onWait?.({ cause: "shared", ahead: groups.size - 1 });
      else w.onWait?.({});
    }
  }

  function pump() {
    const { maxConcurrent: max, perMinute, interactiveReserve } = sanitizePacing(config());
    // With two or more slots, background work keeps at least one.
    const floor = max >= 2 ? 1 : 0;
    const backgroundCap = Math.max(floor, max - interactiveReserve);
    for (;;) {
      const t = now();
      while (starts.length > 0 && t - starts[0]! >= 60_000) starts.shift();
      if (waiters.length === 0) return;
      const inFlight = running.size;
      const backgroundIn = count((s) => s.priority === "background");
      const backgroundWaiting = waiters.some((w) => w.priority === "background");
      const interactive = waiters.filter((w) => w.priority === "interactive").sort((a, b) => a.seq - b.seq)[0];
      const keepForBackground = backgroundWaiting && backgroundIn < floor ? 1 : 0;
      const waiter = interactive && inFlight < max - keepForBackground ? interactive : inFlight < max && backgroundIn < backgroundCap ? nextBackground() : undefined;
      if (!waiter) {
        // A slot opens when a running call finishes: no timer, and the wait has no known length.
        tellSlotWaits();
        return;
      }
      if (starts.length >= perMinute) {
        const delayMs = starts[starts.length - perMinute]! + 60_000 - t;
        for (const w of waiters) w.onWait?.({ delayMs, cause: "rate" });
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
      const slot: Slot = { priority: waiter.priority, group: waiter.group };
      running.add(slot);
      starts.push(t);
      lastStart.set(waiter.group, (startCount += 1));
      waiter.onWait?.(undefined);
      let released = false;
      waiter.resolve(() => {
        if (released) return;
        released = true;
        running.delete(slot);
        pump();
      });
    }
  }

  return {
    acquire({ priority = "background", group, signal, onWait } = {}) {
      if (signal?.aborted) return Promise.reject(abortError());
      return new Promise<() => void>((resolve, reject) => {
        const onAbort = () => {
          const i = waiters.indexOf(waiter);
          if (i >= 0) waiters.splice(i, 1);
          onWait?.(undefined);
          reject(abortError());
          // A waiter that left may have been what kept a slot free.
          pump();
        };
        seq += 1;
        const waiter: Waiter = {
          priority,
          // A call with no group is a group of its own.
          group: group ?? `#${seq}`,
          seq,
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
    stats: () => ({ inFlight: running.size, waiting: waiters.length }),
  };
}
