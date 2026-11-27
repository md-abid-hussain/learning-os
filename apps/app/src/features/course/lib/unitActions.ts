import type { Unit } from "@learning-os/schema";
import { getJobs } from "@/jobs/runtime";
import { discardUnitBuild } from "./build";
import { buildJobId } from "./jobId";

/** Build a unit, or carry on a stopped one: the handler resumes from the saved checkpoint, so nothing finished is redone. */
export function startUnitBuild(courseId: string, courseTitle: string, unit: Pick<Unit, "id" | "title">, now = Date.now()) {
  return getJobs().enqueue({ id: buildJobId(courseId, unit.id, now), kind: "unit.build", where: "cloud", params: { courseId, unitId: unit.id, title: `${courseTitle}: ${unit.title}` } });
}

/** Stop a build. What it finished is kept and the unit shows "Stopped: n of m ready" (the jobs runtime marks it, see `markUnitStopped`). */
export function stopUnitBuild(jobId: string) {
  return getJobs().cancel(jobId);
}

export { discardUnitBuild };
