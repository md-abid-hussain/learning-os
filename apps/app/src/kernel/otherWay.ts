import type { Task } from "@learning-os/kernel";

/**
 * A task pinned to one side, for "Run on this device" and "Run in the cloud" (MD-511). On the device it is device-only (the
 * Kernel runs it ONLY_ON_DEVICE and never falls back to the cloud), with the cloud's extras (Google Search, URL context, the
 * needs a screen set, such as another language) dropped, since the device cannot do them. In the cloud it carries the
 * learner's choice as a need. Only this task changes: nothing module-wide, so calls running at the same time route as usual.
 */
export function pinnedTo(task: Task, target: "device" | "cloud"): Task {
  const { escalation: _escalation, ...rest } = task;
  if (target === "device") return { ...rest, privacy: "device-only", needs: [], searchGrounding: false, urlContext: false };
  return { ...rest, needs: [...new Set([...(task.needs ?? []), "learner-chose-cloud" as const])] };
}
