import { masteryOf } from "./mastery";
import { dueCards } from "./plan";
import { MODEL_VERSION } from "./params";
import type { MasteryLevel, PackState } from "./types";

export const SUMMARY_VERSION = 1;

export interface ConceptSummary {
  level: MasteryLevel;
  /** Score between 0 and 1 at `asOf`, rounded to three decimals. */
  score: number;
  attempts: number;
  correct: number;
  partial: number;
  incorrect: number;
  hintsUsed: number;
  lastSeen: number | null;
}

/**
 * What a teacher sees for one learner and pack: numbers and concept ids only.
 * It has no answers, notes, question ids or free text, and is safe to write to a teacher-readable document.
 */
export interface ProgressSummary {
  v: typeof SUMMARY_VERSION;
  modelVersion: number;
  packId: string;
  asOf: number;
  mastery: Record<string, ConceptSummary>;
  counts: {
    events: number;
    /** Graded answers and card reviews; correct, partial and incorrect add up to this. */
    attempts: number;
    correct: number;
    partial: number;
    incorrect: number;
    hintsUsed: number;
    solutionsViewed: number;
    cardReviews: number;
    /** Events whose AI work ran on the learner's device / in the cloud. Events with no model behind them count in neither. */
    aiOnDevice: number;
    aiInCloud: number;
    cardsDue: number;
    activeDays: number;
    conceptsStarted: number;
    conceptsSecure: number;
  };
  lastActive: number | null;
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

export function summarise(state: PackState, now: number): ProgressSummary {
  const mastery: Record<string, ConceptSummary> = {};
  const counts = {
    events: state.eventCount,
    attempts: 0,
    correct: 0,
    partial: 0,
    incorrect: 0,
    hintsUsed: 0,
    solutionsViewed: 0,
    cardReviews: 0,
    aiOnDevice: Object.values(state.days).reduce((sum, d) => sum + (d.aiDevice ?? 0), 0),
    aiInCloud: Object.values(state.days).reduce((sum, d) => sum + (d.aiCloud ?? 0), 0),
    cardsDue: dueCards(state, now).length,
    activeDays: Object.keys(state.days).length,
    conceptsStarted: 0,
    conceptsSecure: 0,
  };
  let lastActive: number | null = null;
  for (const conceptId of Object.keys(state.concepts).sort()) {
    const view = masteryOf(conceptId, state.concepts[conceptId], now);
    const e = view.evidence;
    mastery[conceptId] = {
      level: view.level,
      score: round3(view.score),
      attempts: e.attempts,
      correct: e.correct,
      partial: e.partial,
      incorrect: e.incorrect,
      hintsUsed: e.hintsUsed,
      lastSeen: e.lastSeen,
    };
    counts.attempts += e.attempts;
    counts.correct += e.correct;
    counts.partial += e.partial;
    counts.incorrect += e.incorrect;
    counts.hintsUsed += e.hintsUsed;
    counts.solutionsViewed += e.solutionsViewed;
    counts.cardReviews += e.cardReviews;
    if (view.level >= 1) counts.conceptsStarted += 1;
    if (view.level >= 3) counts.conceptsSecure += 1;
    if (e.lastSeen !== null && (lastActive === null || e.lastSeen > lastActive)) lastActive = e.lastSeen;
  }
  return { v: SUMMARY_VERSION, modelVersion: MODEL_VERSION, packId: state.packId, asOf: now, mastery, counts, lastActive };
}
