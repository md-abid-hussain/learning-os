import type { CourseRow } from "@/data/db";

export type CourseStatusKind = "building" | "stopped" | "ready" | "idle";

export interface CourseSummary {
  kind: CourseStatusKind;
  /** The status pill's words. */
  status: string;
  /** One short line: "7 units, 2 ready, exam on 12 Dec". Commas, never dots (design-approved.md §2). */
  meta: string;
  /** Units ready out of all units, 0 to 1, for the progress ring. */
  fraction: number;
}

/**
 * What a course row on Home says, from the course record alone. Building wins over Stopped, Stopped over the rest. A course
 * with no full record (a sample or a class course) arrives with every unit already built, so it reads as ready. Pure.
 */
export function courseSummary(row: Pick<CourseRow, "unitCount" | "cardsDue" | "examAt" | "course">, formatDate: (at: number) => string): CourseSummary {
  const units = row.course?.units ?? [];
  const total = units.length || row.unitCount;
  const ready = units.length ? units.filter((u) => u.status === "ready").length : total;
  const building = units.some((u) => u.status === "building" || u.status === "queued");
  const stopped = units.some((u) => u.status === "stopped" || u.status === "failed");
  const kind: CourseStatusKind = building ? "building" : stopped ? "stopped" : ready > 0 ? "ready" : "idle";
  const status = kind === "building" ? "Building" : kind === "stopped" ? "Stopped" : kind === "idle" ? "Not built" : ready === total ? "Ready" : `${ready} of ${total} ready`;
  const parts = [
    `${total} ${total === 1 ? "unit" : "units"}`,
    ready > 0 && ready < total ? `${ready} ready` : null,
    row.cardsDue > 0 ? `${row.cardsDue} ${row.cardsDue === 1 ? "card" : "cards"} due` : null,
    row.examAt ? `exam on ${formatDate(row.examAt)}` : null,
  ].filter((p): p is string => Boolean(p));
  return { kind, status, meta: parts.join(", "), fraction: total > 0 ? ready / total : 0 };
}
