import type { Question } from "@learning-os/schema";
import { newAttempt, type Attempt, type ExamStore, type StoredTest } from "./local";
import type { DeviceMarking } from "./deviceMarking";
import { availability, endsAt } from "./timing";
import type { SubmissionInput, SubmissionRow } from "./tests";

/**
 * A learner's attempt, from start to submission. Every change is written to the device first; the server only ever gets a
 * finished submission, once. Pure of the network: callers pass what to send and what to mark with.
 */

/** Start the test, or pick up the attempt already begun (the timer keeps running from the first start). Null outside the window. */
export async function startAttempt(store: ExamStore, test: StoredTest, uid: string, now: number): Promise<Attempt | null> {
  const existing = await store.getAttempt(test.workspaceId, test.id, uid);
  if (existing) return existing;
  if (availability(test, now) !== "open") return null;
  const created = newAttempt(test.workspaceId, test.id, uid, now);
  await store.putAttempt(created);
  return created;
}

/** True once the attempt cannot take more answers: submitted, or past its end. */
export const isOver = (attempt: Attempt, test: StoredTest, now: number): boolean => attempt.submittedAt !== null || now >= endsAt(test, attempt.startedAt);

/** Record one answer. A submitted attempt, or one past its end, is left as it is. */
export async function saveAnswer(store: ExamStore, test: StoredTest, attempt: Attempt, questionId: string, answer: string, now: number): Promise<Attempt> {
  if (isOver(attempt, test, now)) return attempt;
  const next: Attempt = { ...attempt, answers: { ...attempt.answers, [questionId]: answer.slice(0, 8000) }, updatedAt: now };
  await store.putAttempt(next);
  return next;
}

export async function setFlag(store: ExamStore, test: StoredTest, attempt: Attempt, questionId: string, flagged: boolean, now: number): Promise<Attempt> {
  if (isOver(attempt, test, now)) return attempt;
  const flags = flagged ? [...new Set([...attempt.flags, questionId])] : attempt.flags.filter((f) => f !== questionId);
  const next: Attempt = { ...attempt, flags, updatedAt: now };
  await store.putAttempt(next);
  return next;
}

/**
 * Submit: lock the answers on the device first (so nothing is lost if marking or the network fails), then give written
 * answers a provisional mark on the device, then try to send. The submitted time never changes once set.
 */
export async function submitAttempt(
  store: ExamStore,
  test: StoredTest,
  attempt: Attempt,
  now: number,
  deps: {
    mark(answers: Record<string, string>): Promise<DeviceMarking>;
    send(input: SubmissionInput): Promise<unknown>;
  },
): Promise<Attempt> {
  let current = attempt;
  if (current.submittedAt === null) {
    // A timer that runs out submits at its end, not at the moment a reopened tab noticed.
    current = { ...current, submittedAt: Math.min(now, endsAt(test, current.startedAt)), updatedAt: now };
    await store.putAttempt(current);
  }
  if (current.hadLocalModel === null) {
    const marking = await deps.mark(current.answers).catch((): DeviceMarking => ({ hadLocalModel: false, grades: {} }));
    current = { ...current, hadLocalModel: marking.hadLocalModel, deviceGrades: marking.grades, updatedAt: now };
    await store.putAttempt(current);
  }
  return syncAttempt(store, current, deps.send, now);
}

/** Send a submitted attempt that the server does not have yet. A failure leaves it queued on the device for the next try. */
export async function syncAttempt(store: ExamStore, attempt: Attempt, send: (input: SubmissionInput) => Promise<unknown>, now: number): Promise<Attempt> {
  if (attempt.submittedAt === null || attempt.synced || attempt.hadLocalModel === null) return attempt;
  try {
    await send({ answers: attempt.answers, flags: attempt.flags, deviceGrades: attempt.deviceGrades, startedAt: attempt.startedAt, deviceSubmittedAt: attempt.submittedAt });
  } catch {
    return attempt;
  }
  const next: Attempt = { ...attempt, synced: true, updatedAt: now };
  await store.putAttempt(next);
  return next;
}

/** Keep the teacher's confirmed marks from the server on the device, so results show offline afterwards. */
export async function rememberReview(store: ExamStore, attempt: Attempt, submission: SubmissionRow, now: number): Promise<Attempt> {
  if (Object.keys(submission.review).length === 0 && !attempt.synced) return attempt;
  const next: Attempt = { ...attempt, synced: true, review: submission.review, updatedAt: now };
  await store.putAttempt(next);
  return next;
}

/** The questions of a test, in its order, from the pack on the device. Questions the pack no longer has are skipped. */
export function testQuestions(questions: readonly Question[], questionIds: readonly string[]): Question[] {
  const byId = new Map(questions.map((q) => [q.id, q]));
  return questionIds.flatMap((id) => byId.get(id) ?? []);
}
