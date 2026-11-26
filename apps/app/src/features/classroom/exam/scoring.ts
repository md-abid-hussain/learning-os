import type { Question } from "@learning-os/schema";
import { markMcq, markNumeric } from "@/features/study/lib/marking";
import { isWritten, kindOf, marksOf, type Kind } from "./select";

/**
 * Scoring a submitted test. Multiple-choice and numeric answers are marked from the answers wherever a score is shown, so a
 * mark a device stored for them is never trusted. A written answer counts only once the teacher has confirmed its mark;
 * the device's provisional mark is a suggestion and never adds to a score. An empty written answer scores 0 with nothing to confirm.
 */

/** What the teacher confirmed for one written answer (stored under `review` in the submission). */
export interface ReviewEntry {
  mark: number;
  max: number;
  feedback?: string;
  /** Epoch milliseconds on the teacher's device. */
  at: number;
}

/** What the learner's device suggested for one written answer (stored under `deviceGrades`). */
export interface ProvisionalMark {
  earned: number;
  available: number;
  confidence: number;
  feedback: string;
  criteria: { id: string; marks: number; reason: string }[];
  /** Where the grade ran, from the Kernel trace: always "device" for a test (answers never go to the cloud). */
  target: string;
}

export type RowState = "marked" | "confirmed" | "to-confirm" | "unanswered";

export interface ScoreRow {
  questionId: string;
  kind: Kind;
  state: RowState;
  /** Marks earned; null while a written answer waits for the teacher. */
  earned: number | null;
  available: number;
  answer: string;
}

export interface Score {
  rows: ScoreRow[];
  /** Marks earned by everything already marked or confirmed. */
  earned: number;
  available: number;
  /** Written answers still waiting for the teacher. */
  toConfirm: string[];
}

export const isReviewEntry = (value: unknown): value is ReviewEntry =>
  typeof value === "object" && value !== null && typeof (value as ReviewEntry).mark === "number" && typeof (value as ReviewEntry).max === "number";

export const isProvisional = (value: unknown): value is ProvisionalMark =>
  typeof value === "object" && value !== null && typeof (value as ProvisionalMark).earned === "number" && typeof (value as ProvisionalMark).available === "number";

/** Score a test. `questions` are the test's questions in order; `answers` and `review` come from the submission. */
export function scoreTest(questions: readonly Question[], answers: Record<string, string>, review: Record<string, unknown> = {}): Score {
  const rows: ScoreRow[] = questions.map((q): ScoreRow => {
    const answer = (answers[q.id] ?? "").trim();
    const available = marksOf(q);
    const base = { questionId: q.id, kind: kindOf(q), available, answer };
    if (answer === "") return { ...base, state: "unanswered", earned: 0 };
    if (!isWritten(q)) {
      const marked = q.type === "mcq" ? markMcq(q, answer) : markNumeric(q, answer);
      return { ...base, state: "marked", earned: marked.outcome === "correct" ? available : 0 };
    }
    const confirmed = review[q.id];
    if (isReviewEntry(confirmed)) return { ...base, state: "confirmed", earned: Math.max(0, Math.min(available, confirmed.mark)) };
    return { ...base, state: "to-confirm", earned: null };
  });
  return {
    rows,
    earned: rows.reduce((sum, r) => sum + (r.earned ?? 0), 0),
    available: rows.reduce((sum, r) => sum + r.available, 0),
    toConfirm: rows.filter((r) => r.state === "to-confirm").map((r) => r.questionId),
  };
}

/** The concept with the lowest share of marks across a score, for "Weakest: ...". Null when nothing was lost, or when the test covers only one concept. */
export function weakestConcept(questions: readonly Question[], score: Score): string | null {
  const by = new Map<string, { earned: number; available: number }>();
  score.rows.forEach((row, i) => {
    if (row.earned === null) return;
    const concept = questions[i]!.conceptIds[0]!;
    const entry = by.get(concept) ?? { earned: 0, available: 0 };
    entry.earned += row.earned;
    entry.available += row.available;
    by.set(concept, entry);
  });
  // With one concept there is nothing to compare it with.
  if (by.size < 2) return null;
  let worst: [string, number] | null = null;
  for (const [concept, { earned, available }] of by) {
    const share = available === 0 ? 1 : earned / available;
    if (share < 1 && (worst === null || share < worst[1])) worst = [concept, share];
  }
  return worst?.[0] ?? null;
}

export interface Release {
  now: number;
  closesAt: number;
  showResults: boolean;
}

/** Results reach a learner only when the window has closed, the test shows results, and no written mark is still waiting. */
export function resultsReleased(release: Release, score: Score): boolean {
  return release.showResults && release.now >= release.closesAt && score.toConfirm.length === 0;
}

/**
 * What a learner who has submitted is told while no result is shown. After the window has closed the only thing left to wait
 * for is the teacher's check of the written marks, so say that instead of promising a result "after the test closes".
 */
export function submittedNote(release: Release, score: Score, closesWhen: string): string {
  if (!release.showResults) return "Your teacher will share results with you.";
  if (release.now >= release.closesAt && score.toConfirm.length > 0) return "Marks pending your teacher's check. Your result appears here once every written mark is confirmed.";
  return `You will see your result after the test closes on ${closesWhen} and your teacher has confirmed the written marks.`;
}

/** A whole number of marks from 0 to the maximum. */
export function validMark(mark: number, max: number): boolean {
  return Number.isInteger(mark) && mark >= 0 && mark <= max;
}
