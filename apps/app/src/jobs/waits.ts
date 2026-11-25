import type { TaskWait } from "@learning-os/kernel";
import { useEffect, useState, useSyncExternalStore } from "react";

/**
 * What a running job is waiting for, as the Jobs tray shows it: "Waiting for the cloud (retrying in 12 s)". The job runs
 * in whichever tab holds the lock and the tray may be open in another, so waits are shared over a BroadcastChannel. They
 * are live state only: nothing is stored, and a wait older than its own end time is ignored.
 */

export interface JobWait {
  reason: TaskWait["reason"];
  /** When the wait ends (epoch ms), when the Kernel knew how long it would be. */
  until?: number;
}

const CHANNEL = "learning-os-job-waits";
const waits = new Map<string, JobWait>();
const listeners = new Set<() => void>();
let snapshot: ReadonlyMap<string, JobWait> = new Map();
let channel: BroadcastChannel | null | undefined;

function notify() {
  snapshot = new Map(waits);
  for (const listener of [...listeners]) listener();
}

function apply(jobId: string, wait: JobWait | undefined) {
  if (wait) waits.set(jobId, wait);
  else waits.delete(jobId);
  notify();
}

function open(): BroadcastChannel | null {
  if (channel !== undefined) return channel;
  try {
    channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(CHANNEL);
    channel?.addEventListener("message", (event: MessageEvent<{ jobId?: unknown; wait?: unknown }>) => {
      const { jobId, wait } = event.data ?? {};
      if (typeof jobId !== "string") return;
      apply(jobId, parseWait(wait));
    });
  } catch {
    channel = null;
  }
  return channel;
}

/** A wait that came over the channel, checked: anything unexpected is no wait. */
function parseWait(value: unknown): JobWait | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const v = value as Record<string, unknown>;
  if (v.reason !== "pacing" && v.reason !== "retry") return undefined;
  return { reason: v.reason, ...(typeof v.until === "number" && Number.isFinite(v.until) ? { until: v.until } : {}) };
}

/** Called by the job's handler as the Kernel reports waits; `undefined` ends the wait. */
export function publishJobWait(jobId: string, wait: TaskWait | undefined, now: number = Date.now()): void {
  const next: JobWait | undefined = wait ? { reason: wait.reason, ...(wait.delayMs !== undefined ? { until: now + wait.delayMs } : {}) } : undefined;
  apply(jobId, next);
  try {
    open()?.postMessage({ jobId, wait: next ?? null });
  } catch {
    // A closed channel only means other tabs do not see the wait.
  }
}

function subscribe(listener: () => void): () => void {
  open();
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** The wait of one job, live. */
export function useJobWait(jobId: string): JobWait | undefined {
  return useSyncExternalStore(subscribe, () => snapshot, () => snapshot).get(jobId);
}

/** The current time, ticking each second while `active`, so a countdown moves. */
export function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

/** The tray's line for a waiting job. The countdown never reads below 1 s, and without a known end it says what is happening. */
export function waitLine(wait: JobWait, now: number): string {
  const seconds = wait.until === undefined ? undefined : Math.max(1, Math.ceil((wait.until - now) / 1000));
  const when = seconds === undefined ? undefined : seconds >= 60 ? `${Math.ceil(seconds / 60)} min` : `${seconds} s`;
  if (wait.reason === "retry") return when ? `Waiting for the cloud (retrying in ${when})` : "Waiting for the cloud (retrying shortly)";
  return when ? `Waiting for the cloud (next request in ${when})` : "Waiting for the cloud (other requests are ahead)";
}
