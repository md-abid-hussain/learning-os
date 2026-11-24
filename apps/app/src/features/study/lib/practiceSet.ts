import type { PackState } from "@learning-os/learner-model";
import type { Pack, Question } from "@learning-os/schema";

export const SET_SIZE = 10;

export interface PracticeSet {
  /** What the heading says: the concept's title, or the pack's. */
  title: string;
  questions: Question[];
}

/**
 * The questions of one practice session. `setId` is a concept id ("this concept's questions") or nothing ("the whole pack").
 * Questions never answered come first, then ones last missed, then the rest, each group in pack order, and no more than ten.
 * The set is picked once when the session opens, so it does not reshuffle under the learner as their answers change it.
 */
export function buildSet(pack: Pack, state: PackState, setId: string | undefined): PracticeSet | null {
  const concept = setId ? pack.concepts.find((c) => c.id === setId) : undefined;
  if (setId && !concept) return null;
  const pool = concept ? pack.questions.filter((q) => q.conceptIds.includes(concept.id)) : pack.questions;

  const record = (q: Question) => q.conceptIds.map((id) => state.concepts[id]?.questions[q.id]).find((r) => r !== undefined);
  const rank = (q: Question) => {
    const r = record(q);
    return r === undefined ? 0 : r.lastOutcome === "correct" ? 2 : 1;
  };
  const questions = pool
    .map((q, index) => ({ q, index, rank: rank(q) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .slice(0, SET_SIZE)
    .map((x) => x.q);
  return { title: concept ? concept.title : pack.title, questions };
}
