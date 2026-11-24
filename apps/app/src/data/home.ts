import type { Job } from "@learning-os/schema";
import type { CourseRow } from "./db";

const DAY = 24 * 60 * 60 * 1000;

export interface NextUp {
  course: CourseRow;
  /** Whole days until the exam, never negative; undefined when the course has no exam date. */
  daysToExam?: number;
}

export interface Suggestion {
  id: string;
  text: string;
}

export interface HomeModel {
  next: NextUp | null;
  running: Job[];
  suggestions: Suggestion[];
  /** Captures waiting from the extension inbox (P10 supplies the count). */
  capturesWaiting: number;
}

export function daysUntil(at: number, now: number): number {
  return Math.max(0, Math.ceil((at - now) / DAY));
}

/**
 * What the learner should do next: the course whose exam is soonest and not past; otherwise the one with the most cards due;
 * otherwise the most recently touched. Pure, so Home shows the same thing the tests describe.
 */
export function pickNext(courses: readonly CourseRow[], now: number): NextUp | null {
  if (courses.length === 0) return null;
  const upcoming = courses.filter((c) => c.examAt !== undefined && c.examAt >= now).sort((a, b) => a.examAt! - b.examAt!);
  const course =
    upcoming[0] ??
    [...courses].sort((a, b) => b.cardsDue - a.cardsDue || b.updatedAt - a.updatedAt)[0]!;
  return { course, daysToExam: course.examAt !== undefined && course.examAt >= now ? daysUntil(course.examAt, now) : undefined };
}

/** Suggestions by rule, shown only when they apply. P2 adds device-written ones; these are the always-correct fallbacks. */
export function suggest(next: NextUp | null, capturesWaiting: number): Suggestion[] {
  const out: Suggestion[] = [];
  if (next && next.daysToExam !== undefined && next.daysToExam <= 14) {
    out.push({ id: "revision-quiz", text: `Build a revision quiz for the ${next.course.title} exam` });
  }
  if (next && next.course.weakConcepts[0]) {
    out.push({ id: "weak-concept", text: `Practise ${next.course.weakConcepts[0].toLowerCase()} again` });
  }
  if (capturesWaiting > 0) {
    out.push({ id: "captures", text: capturesWaiting === 1 ? "One capture is waiting from the extension" : `${capturesWaiting} captures are waiting from the extension` });
  }
  return out.slice(0, 3);
}

export function deriveHome(courses: readonly CourseRow[], jobs: readonly Job[], now: number, capturesWaiting = 0): HomeModel {
  const next = pickNext(courses, now);
  return {
    next,
    running: jobs.filter((j) => j.state === "running" || j.state === "queued").sort((a, b) => b.updatedAt - a.updatedAt),
    suggestions: suggest(next, capturesWaiting),
    capturesWaiting,
  };
}
