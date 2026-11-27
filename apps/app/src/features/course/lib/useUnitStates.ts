import type { Course, Job, Unit } from "@learning-os/schema";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "@/data/db";
import { isPartialRow, packIdFor } from "./build";
import { summarizeBuild, unitState, type BuildSummary, type UnitView } from "./unitState";

export interface UnitEntry {
  courseId: string;
  courseTitle: string;
  course: Course;
  unit: Unit;
  /** Where the unit's pack is (or will be) saved. */
  packId: string;
  view: UnitView;
}

export const unitKey = (courseId: string, unitId: string) => `${courseId}/${unitId}`;

/** Every built or unbuilt unit of the learner's syllabus courses (or of one course), with its state. Live: it re-reads when a build saves, a job moves or a pack lands. */
export async function readUnitStates(courseId?: string): Promise<UnitEntry[]> {
  const rows = courseId ? [await db.courses.get(courseId)].filter((r) => r !== undefined) : await db.courses.toArray();
  const builds = new Map<string, BuildSummary>((await db.builds.toArray()).map((b) => [b.buildId, summarizeBuild(b)]));
  const jobs = await db.jobs.where("kind").equals("unit.build").toArray();
  const packIds = new Set((await db.packs.toCollection().primaryKeys()).map(String));
  const jobsFor = new Map<string, Job[]>();
  for (const job of jobs) {
    const key = unitKey(String(job.params.courseId ?? ""), String(job.params.unitId ?? ""));
    jobsFor.set(key, [...(jobsFor.get(key) ?? []), job]);
  }
  // Whether a stored pack is partial is read from the pack itself, only for units that are not marked ready (few rows).
  const partialIds = new Set<string>();
  for (const row of rows) {
    for (const unit of row.course?.units ?? []) {
      const packId = unit.packId ?? packIdFor(row.id, unit.id);
      if (unit.status !== "ready" && packIds.has(packId) && isPartialRow(await db.packs.get(packId))) partialIds.add(packId);
    }
  }
  return rows.flatMap((row) => {
    const course = row.course;
    if (!course) return [];
    return [...course.units]
      .sort((a, b) => a.order - b.order)
      .map((unit) => {
        const packId = unit.packId ?? packIdFor(course.id, unit.id);
        const partial = partialIds.has(packId);
        const view = unitState({ unit, build: builds.get(packIdFor(course.id, unit.id)), jobs: jobsFor.get(unitKey(course.id, unit.id)), hasPack: packIds.has(packId) && !partial, hasPartial: partial });
        return { courseId: course.id, courseTitle: row.title, course, unit, packId, view };
      });
  });
}

/** `undefined` while the first read is pending. */
export function useUnitStates(courseId?: string): UnitEntry[] | undefined {
  return useLiveQuery(() => readUnitStates(courseId), [courseId]);
}
