import type { Task } from "@learning-os/kernel";
import { getKernel, useRuntime } from "./runtime";

/** Where a task would run if it started now. `blocked` means the Kernel would refuse it (for example a device-only workspace). */
export type PlannedRun = "device" | "cloud" | "queued" | "blocked";

/**
 * Asks the Kernel where a task would run right now, without running it, so a control can say "Runs on this device" or
 * "Uses the cloud" before it is pressed. It re-reads when the device, the connection or the allowance changes.
 */
export function usePlannedRun(task: Task | null): PlannedRun {
  useRuntime(); // the environment the Kernel reads changes with the runtime state
  const kernel = getKernel();
  if (!task || !kernel) return "cloud";
  const decision = kernel.plan(task);
  if (decision.action === "run") return decision.target;
  return decision.action === "queue" ? "queued" : "blocked";
}
