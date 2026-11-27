import type { AgentStepLite } from "@learning-os/schema";
import { useSyncExternalStore } from "react";

/**
 * Answers being written right now, by thread. Kept outside React so a question keeps running, and is saved, when the
 * learner leaves the page; coming back shows it still streaming.
 */
export interface LiveStep {
  key: string;
  label: string;
  done?: AgentStepLite;
}

export interface LiveRun {
  threadId: string;
  question: string;
  /** "device": answering on this device (offline or device only). */
  where: "cloud" | "device";
  steps: LiveStep[];
  text: string;
  /** Set when the run failed: what to say, and that Retry can run it again. */
  error?: string;
  controller: AbortController;
}

const runs = new Map<string, LiveRun>();
const listeners = new Set<() => void>();
let version = 0;

const emit = () => {
  version += 1;
  for (const l of [...listeners]) l();
};

export const liveRun = (threadId: string | null): LiveRun | undefined => (threadId ? runs.get(threadId) : undefined);

export function startRun(run: Omit<LiveRun, "steps" | "text">): LiveRun {
  runs.get(run.threadId)?.controller.abort();
  const live: LiveRun = { ...run, steps: [], text: "" };
  runs.set(run.threadId, live);
  emit();
  return live;
}

export function updateRun(threadId: string, patch: (run: LiveRun) => Partial<LiveRun>): void {
  const run = runs.get(threadId);
  if (!run) return;
  runs.set(threadId, { ...run, ...patch(run) });
  emit();
}

export function endRun(threadId: string, run?: LiveRun): void {
  if (run && runs.get(threadId)?.controller !== run.controller) return;
  runs.delete(threadId);
  emit();
}

export function stopRun(threadId: string): void {
  runs.get(threadId)?.controller.abort();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** The live run of a thread, re-rendering as it changes. */
export function useLiveRun(threadId: string | null): LiveRun | undefined {
  useSyncExternalStore(subscribe, () => version);
  return liveRun(threadId);
}
