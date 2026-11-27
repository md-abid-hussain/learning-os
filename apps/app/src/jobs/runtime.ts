import { broadcastJobChannel, createJobRuntime, webLocksLeader, type JobRuntime } from "@learning-os/jobs";
import { createUnitBuildHandler, markUnitStopped } from "@/features/course/lib/build";
import { registerLibraryJobs } from "@/features/library/lib/handlers";
import { deviceOnlyNow, withDeviceOnlyScope } from "@/kernel/runtime";
import { dexieJobStore } from "./store";

/** A job started while a device-only class applies carries that with it (`params.deviceOnly`), and its tasks are device-only whenever it runs. */
export const stampJobParams = (params: Record<string, unknown> | undefined, deviceOnly: boolean): Record<string, unknown> | undefined => (deviceOnly ? { ...params, deviceOnly: true } : params);

export function stampJobs(rt: JobRuntime): JobRuntime {
  const enqueue = rt.enqueue.bind(rt);
  const register = rt.register.bind(rt);
  rt.enqueue = (input) => enqueue({ ...input, params: stampJobParams(input.params, deviceOnlyNow()) });
  rt.register = (kind, handler) =>
    register(kind, (ctx) => {
      const on = ctx.job.params?.deviceOnly === true;
      return withDeviceOnlyScope(on, () => handler({ ...ctx, enqueueChild: (input) => ctx.enqueueChild({ ...input, params: stampJobParams(input.params, on) }) }));
    });
  return rt;
}

/** A failure caused by having no connection: the browser says it is offline and the error looks like a network one (a bug in a handler is not held). */
export const isOffline = (error: unknown): boolean =>
  typeof navigator !== "undefined" && !navigator.onLine && /fetch|network|offline|connection|load failed/i.test(error instanceof Error ? error.message : String(error));

let runtime: JobRuntime | null = null;

/**
 * The app's one jobs runtime. Created on first use and started by the shell. Whichever tab holds the Web Lock runs the
 * queue (device pool 1, cloud pool 3); every tab can enqueue and watch. Work runs only while a Learning OS tab is open:
 * there is no server on the free plan, and the tray says so.
 */
export function getJobs(): JobRuntime {
  if (!runtime) {
    runtime = stampJobs(createJobRuntime({ store: dexieJobStore(), lock: webLocksLeader(), channel: broadcastJobChannel(), isOffline }));
    registerLibraryJobs(runtime);
    runtime.register("unit.build", createUnitBuildHandler());
    // A cancelled unit build keeps what it finished: the unit becomes "Stopped: n of m ready", whichever tab or button cancelled it.
    runtime.subscribe(({ type, job }) => {
      if (type === "updated" && job.kind === "unit.build" && job.state === "cancelled") void markUnitStopped(String(job.params.courseId ?? ""), String(job.params.unitId ?? "")).catch(() => undefined);
    });
    // The connection is back: jobs held for lack of it run again (once; the leader tab runs them).
    addEventListener("online", () => void runtime?.resumeOffline());
  }
  return runtime;
}

export function startJobs(): void {
  getJobs().start();
}
