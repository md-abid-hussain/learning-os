import type { CourseKind } from "@learning-os/schema";
import type { CourseRow } from "@/data/db";

/** The status pill of a course or a catalog course (design-approved.md §4). */
export type PillTone = "ready" | "building" | "stopped" | "queued" | "not-built";
export interface Pill {
  tone: PillTone;
  label: string;
}

export interface CourseSummary {
  id: string;
  title: string;
  /** Short meta parts, shown as separate spans ("7 units", "Exam on 12 Dec"). */
  meta: string[];
  status: Pill;
  /** Units ready, 0 to 1 (the progress ring). */
  progress: number;
}

const exam = (ms: number, locale?: string) => new Date(ms).toLocaleDateString(locale ?? "en-GB", { day: "numeric", month: "short" });

/** One course row on Courses: units ready, building, stopped or waiting, from the course's own units. */
export function courseSummary(row: CourseRow, now = Date.now(), locale?: string): CourseSummary {
  const units = row.course?.units;
  const total = units?.length ?? row.unitCount;
  // A course from before syllabus import (a sample) is its built packs: all ready.
  const ready = units ? units.filter((u) => u.status === "ready").length : total;
  const building = units?.some((u) => u.status === "building") ?? false;
  const queued = units?.some((u) => u.status === "queued") ?? false;
  const stopped = units?.some((u) => u.status === "stopped") ?? false;
  const status: Pill =
    total > 0 && ready === total
      ? { tone: "ready", label: "Ready" }
      : building
        ? { tone: "building", label: `Building ${ready} of ${total}` }
        : queued
          ? { tone: "queued", label: "Queued" }
          : stopped
            ? { tone: "stopped", label: `Stopped ${ready} of ${total}` }
            : { tone: "not-built", label: ready > 0 ? `${ready} of ${total} ready` : "Not built" };
  const meta = [
    `${total} ${total === 1 ? "unit" : "units"}`,
    row.examAt !== undefined && row.examAt >= now ? `Exam on ${exam(row.examAt, locale)}` : null,
    row.cardsDue > 0 ? `${row.cardsDue} ${row.cardsDue === 1 ? "card" : "cards"} due` : null,
  ].filter((m): m is string => m !== null);
  return { id: row.id, title: row.title, meta, status, progress: total > 0 ? ready / total : 0 };
}

/** Courses, most recently touched first. */
export const sortCourses = (rows: readonly CourseRow[]): CourseRow[] => [...rows].sort((a, b) => b.updatedAt - a.updatedAt);

export const KIND_LABELS: Record<CourseKind, string> = {
  concepts: "Concepts",
  coding: "Coding",
  "maths-science": "Maths and science",
  languages: "Languages",
  "hands-on": "Hands-on skills",
};

export const LEVEL_LABELS = { beginner: "Beginner", intermediate: "Intermediate", advanced: "Advanced" } as const;

/** A stored kind (one of ours, or older free text) as a label. */
export const kindLabel = (kind: string | undefined): string | undefined => (kind ? (KIND_LABELS as Record<string, string>)[kind] ?? kind : undefined);
