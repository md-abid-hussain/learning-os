import {
  blockedConcepts,
  dueCards,
  masteryByConcept,
  readyNewConcepts,
  weakConcepts,
  type MasteryLevel,
  type MasteryView,
  type PackState,
} from "@learning-os/learner-model";
import type { Concept, Pack } from "@learning-os/schema";

/** What a concept's row offers, from its mastery level: 0 and 1 Learn, 2 Practise, 3 and 4 Review (S3.3). */
export type ConceptAction = "learn" | "practise" | "review";

export const ACTION_LABEL: Record<ConceptAction, string> = { learn: "Learn", practise: "Practise", review: "Review" };

export function actionForLevel(level: MasteryLevel): ConceptAction {
  return level <= 1 ? "learn" : level === 2 ? "practise" : "review";
}

export interface ConceptRow {
  concept: Concept;
  mastery: MasteryView;
  action: ConceptAction;
  /** Earlier concepts this one is still waiting for (not yet Practising). */
  blockedBy: string[];
}

/** Every concept of a pack, in pack order, with its mastery now and what to do next with it. */
export function conceptRows(pack: Pack, state: PackState, now: number): ConceptRow[] {
  const views = masteryByConcept(state, pack, now);
  const blocked = new Map(blockedConcepts(state, pack, now).map((b) => [b.conceptId, b.blockedBy]));
  return pack.concepts.map((concept, index) => {
    const mastery = views[index]!;
    return { concept, mastery, action: actionForLevel(mastery.level), blockedBy: blocked.get(concept.id) ?? [] };
  });
}

/** "3 of 9 concepts secure": Secure and Mastered both count. */
export function secureCount(rows: readonly ConceptRow[]): number {
  return rows.filter((row) => row.mastery.level >= 3).length;
}

/** The pack's overall level: the average of its concepts' levels, rounded down, so it never reads higher than the work done. */
export function packLevel(rows: readonly ConceptRow[]): MasteryLevel {
  if (rows.length === 0) return 0;
  const mean = rows.reduce((sum, row) => sum + row.mastery.level, 0) / rows.length;
  return Math.min(4, Math.max(0, Math.floor(mean))) as MasteryLevel;
}

export interface ContinueTarget {
  conceptId: string;
  action: ConceptAction;
  /** Nothing has been studied in this pack yet. */
  fresh: boolean;
  /** Read it (explanation shown) but no question answered yet: the learner stopped part way through Learn. */
  partWayThroughLearn: boolean;
}

/**
 * Where "Continue" goes. A new pack starts at its first concept. After that: the concept being worked on (started but not
 * yet secure, prerequisites first), then the next new concept whose prerequisites are in place, then the secure concept that
 * has faded most, then the first concept.
 */
export function continueTarget(pack: Pack, state: PackState, now: number): ContinueTarget {
  const rows = conceptRows(pack, state, now);
  const first = rows[0]!;
  const started = rows.some((row) => row.mastery.evidence.lastSeen !== null);
  const make = (row: ConceptRow, fresh = false): ContinueTarget => ({
    conceptId: row.concept.id,
    action: row.action,
    fresh,
    partWayThroughLearn:
      row.action === "learn" && row.mastery.evidence.explained > 0 && row.mastery.evidence.attempts === 0,
  });
  if (!started) return make(first, true);

  const byId = new Map(rows.map((row) => [row.concept.id, row]));
  const working = weakConcepts(state, pack, now).find((w) => w.blockedBy.length === 0) ?? weakConcepts(state, pack, now)[0];
  if (working) return make(byId.get(working.conceptId)!);

  const next = readyNewConcepts(state, pack, now)[0];
  if (next) return make(byId.get(next)!);

  const fading = [...rows].filter((row) => row.mastery.level >= 3).sort((a, b) => a.mastery.retention - b.mastery.retention)[0];
  return make(fading ?? first);
}

/** Cards due now, for the tab count. */
export function dueCount(state: PackState, now: number): number {
  return dueCards(state, now).length;
}

export interface StudyCounts {
  /** Concepts whose explanation the learner has opened at least once. */
  read: number;
  concepts: number;
  /** Questions answered at least once, of all the unit's questions. */
  answered: number;
  questions: number;
  due: number;
  cards: number;
}

/** The unit home's "Ways to study" lines: how much of each way the learner has used. All from the pack and the learner model. */
export function studyCounts(pack: Pack, state: PackState, now: number): StudyCounts {
  const rows = conceptRows(pack, state, now);
  const ids = new Set(pack.questions.map((q) => q.id));
  const answered = new Set(Object.values(state.concepts).flatMap((c) => Object.keys(c.questions).filter((id) => ids.has(id))));
  return {
    read: rows.filter((r) => r.mastery.evidence.explained > 0 || r.mastery.evidence.attempts > 0).length,
    concepts: rows.length,
    answered: answered.size,
    questions: ids.size,
    due: dueCount(state, now),
    cards: Object.keys(state.cards).length,
  };
}
