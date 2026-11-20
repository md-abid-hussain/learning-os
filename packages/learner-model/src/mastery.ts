import { DAY_MS, MASTERY } from "./params";
import {
  LEVEL_NAMES,
  type ConceptState,
  type GradedOutcome,
  type MasteryLevel,
  type MasteryView,
} from "./types";

export function emptyConcept(): ConceptState {
  return {
    evidence: {
      attempts: 0,
      correct: 0,
      partial: 0,
      incorrect: 0,
      hintsUsed: 0,
      solutionsViewed: 0,
      explained: 0,
      cardReviews: 0,
      lastSeen: null,
    },
    score: 0,
    questions: {},
    pending: {},
  };
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** Share of a score kept after `fromTs` to `toTs` without practice. */
export function retention(fromTs: number | null, toTs: number): number {
  if (fromTs === null) return 1;
  const days = Math.max(0, (toTs - fromTs) / DAY_MS);
  const effective = Math.max(0, days - MASTERY.graceDays);
  return Math.pow(0.5, effective / MASTERY.halfLifeDays);
}

export interface Assist {
  hints: number;
  solutionViewed: boolean;
}

/** How far one graded attempt moves the score, and toward which value. */
export function attemptEffect(
  outcome: GradedOutcome,
  assist: Assist,
  confidence: number | undefined,
): { credit: number; weight: number } {
  let credit: number = MASTERY.credit[outcome];
  credit *= 1 - MASTERY.hintPenalty * Math.min(assist.hints, MASTERY.maxHints);
  if (assist.solutionViewed) credit = Math.min(credit, MASTERY.solutionViewedCap);
  let weight: number = MASTERY.weight;
  if (confidence !== undefined) {
    if (outcome !== "incorrect" && confidence < MASTERY.luckyGuessBelow) credit *= MASTERY.luckyGuessFactor;
    if (outcome === "incorrect" && confidence >= MASTERY.confidentlyWrongFrom) {
      weight = Math.min(1, weight * MASTERY.confidentlyWrongWeightFactor);
    }
  }
  return { credit, weight };
}

/** Move the (already decayed) score toward the credit of one attempt. */
export function applyAttempt(score: number, credit: number, weight: number): number {
  return clamp01(score + weight * (credit - score));
}

export function levelOf(score: number, attempts: number, anyEvidence: boolean): MasteryLevel {
  if (!anyEvidence) return 0;
  const L = MASTERY.levels;
  if (score >= L.mastered && attempts >= L.masteredMinAttempts) return 4;
  if (score >= L.secure && attempts >= L.secureMinAttempts) return 3;
  if (score >= L.practising) return 2;
  return 1;
}

/** Mastery of one concept at a moment in time, with time decay applied. */
export function masteryOf(conceptId: string, concept: ConceptState | undefined, now: number): MasteryView {
  const c = concept ?? emptyConcept();
  const kept = retention(c.evidence.lastSeen, now);
  const score = c.score * kept;
  const level = levelOf(score, c.evidence.attempts, c.evidence.lastSeen !== null);
  return { conceptId, score, level, levelName: LEVEL_NAMES[level], retention: kept, evidence: c.evidence };
}
