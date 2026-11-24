import { broadcastJobChannel, createJobRuntime, webLocksLeader, type JobRuntime } from "@learning-os/jobs";
import { createUnitBuildHandler } from "@/features/course/lib/build";
import { registerLibraryJobs } from "@/features/library/lib/handlers";
import { dexieJobStore } from "./store";

let runtime: JobRuntime | null = null;

/**
 * The app's one jobs runtime. Created on first use and started by the shell. Whichever tab holds the Web Lock runs the
 * queue (device pool 1, cloud pool 3); every tab can enqueue and watch. Work runs only while a Learning OS tab is open:
 * there is no server on the free plan, and the tray says so.
 */
export function getJobs(): JobRuntime {
  if (!runtime) {
    runtime = createJobRuntime({ store: dexieJobStore(), lock: webLocksLeader(), channel: broadcastJobChannel() });
    registerLibraryJobs(runtime);
    runtime.register("unit.build", createUnitBuildHandler());
  }
  return runtime;
}

export function startJobs(): void {
  getJobs().start();
}
