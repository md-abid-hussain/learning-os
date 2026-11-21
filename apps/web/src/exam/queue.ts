import type { Question } from "@learning-os/schema";
import { isProvisional, type ProvisionalMark } from "./scoring";
import { isWritten, marksOf } from "./select";
import type { SubmissionRow } from "./tests";

/** The teacher's "Marks to confirm" queue: every written answer that counts and has no confirmed mark yet. */

export interface QueueItem {
  /** `${learnerUid}/${questionId}`, stable while the item is in the queue. */
  id: string;
  learnerUid: string;
  question: Question;
  /** 1-based position of the question in the test. */
  number: number;
  answer: string;
  max: number;
  /** The suggestion from the learner's device, when that device had a local model. */
  provisional: ProvisionalMark | null;
}

export function buildQueue(questions: readonly Question[], submissions: readonly SubmissionRow[]): QueueItem[] {
  const items: QueueItem[] = [];
  for (const sub of submissions) {
    questions.forEach((question, i) => {
      if (!isWritten(question)) return;
      const answer = (sub.answers[question.id] ?? "").trim();
      if (answer === "" || sub.review[question.id] !== undefined) return;
      const given = sub.deviceGrades[question.id];
      items.push({ id: `${sub.uid}/${question.id}`, learnerUid: sub.uid, question, number: i + 1, answer, max: marksOf(question), provisional: isProvisional(given) ? given : null });
    });
  }
  return items;
}

/** The queue after one mark is confirmed: that item is gone, the rest keep their order. */
export const without = (queue: readonly QueueItem[], id: string): QueueItem[] => queue.filter((item) => item.id !== id);
