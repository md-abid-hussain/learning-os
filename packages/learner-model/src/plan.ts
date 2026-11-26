import type { Pack } from "@learning-os/schema";
import { masteryOf } from "./mastery";
import { compareStrings } from "./order";
import { DAY_MS, PLAN } from "./params";
import type { MasteryLevel, MasteryView, PackState } from "./types";

// ---------------------------------------------------------------- mastery views

/** Mastery of every concept in the pack at `now`, in pack order. Concepts with no events are Not started. */
export function masteryByConcept(state: PackState, pack: Pick<Pack, "concepts">, now: number): MasteryView[] {
  return pack.concepts.map((c) => masteryOf(c.id, state.concepts[c.id], now));
}

// ---------------------------------------------------------------- streaks

export interface StreakInfo {
  /** Consecutive active days ending today, or ending yesterday if today has no activity yet. */
  current: number;
  longest: number;
  activeToday: boolean;
}

function dayNumber(ts: number, tzOffsetMinutes: number): number {
  return Math.floor((ts + tzOffsetMinutes * 60_000) / DAY_MS);
}

/** Study streak over one or several packs. Any recorded event makes a day active. */
export function streak(states: PackState | readonly PackState[], now: number): StreakInfo {
  const list = Array.isArray(states) ? (states as readonly PackState[]) : [states as PackState];
  const days = new Set<number>();
  for (const s of list) for (const key of Object.keys(s.days)) days.add(Number(key));
  const tz = list[0]?.config.tzOffsetMinutes ?? 0;
  const today = dayNumber(now, tz);
  const sorted = [...days].sort((a, b) => a - b);

  let longest = 0;
  let run = 0;
  let previous: number | null = null;
  for (const day of sorted) {
    run = previous !== null && day === previous + 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
    previous = day;
  }

  const activeToday = days.has(today);
  let current = 0;
  for (let day = activeToday ? today : today - 1; days.has(day); day -= 1) current += 1;
  return { current, longest, activeToday };
}

// ---------------------------------------------------------------- activity history

export interface DayHistory {
  /** Whole days before today: 0 is today, 1 is yesterday. */
  daysAgo: number;
  events: number;
  answered: number;
  correct: number;
  firstTimeCorrect: number;
  cardReviews: number;
}

export interface RecentActivity {
  /** One entry per day, today first, including days with no activity. */
  days: DayHistory[];
  answered: number;
  correct: number;
  firstTimeCorrect: number;
  cardReviews: number;
}

/** Activity over the last `window` days (today included) across one or several packs, for the history on Progress. */
export function recentActivity(states: PackState | readonly PackState[], now: number, window = 7): RecentActivity {
  const list = Array.isArray(states) ? (states as readonly PackState[]) : [states as PackState];
  const tz = list[0]?.config.tzOffsetMinutes ?? 0;
  const today = dayNumber(now, tz);
  const days: DayHistory[] = [];
  const total = { answered: 0, correct: 0, firstTimeCorrect: 0, cardReviews: 0 };
  for (let daysAgo = 0; daysAgo < window; daysAgo += 1) {
    const entry: DayHistory = { daysAgo, events: 0, answered: 0, correct: 0, firstTimeCorrect: 0, cardReviews: 0 };
    for (const s of list) {
      const d = s.days[String(today - daysAgo)];
      if (!d) continue;
      entry.events += d.events;
      entry.answered += d.answered;
      entry.correct += d.correct;
      entry.firstTimeCorrect += d.firstTimeCorrect;
      entry.cardReviews += d.cardReviews;
    }
    total.answered += entry.answered;
    total.correct += entry.correct;
    total.firstTimeCorrect += entry.firstTimeCorrect;
    total.cardReviews += entry.cardReviews;
    days.push(entry);
  }
  return { days, ...total };
}

/** Cards that fall due after `from` and at or before `until`, for "Tomorrow: 5". */
export function dueWithin(state: PackState, from: number, until: number): number {
  return Object.values(state.cards).filter((c) => c.due > from && c.due <= until).length;
}

// ---------------------------------------------------------------- flashcards

export interface DueCard {
  questionId: string;
  conceptId: string;
  due: number;
  /** Whole days past the due moment, 0 when due within the last day. */
  overdueDays: number;
  lapses: number;
  reps: number;
  /** 0 New, 1 Learning, 2 Review, 3 Relearning. */
  fsrsState: 0 | 1 | 2 | 3;
}

/** Cards due at or before `now`, most overdue first. */
export function dueCards(state: PackState, now: number): DueCard[] {
  return Object.values(state.cards)
    .filter((c) => c.due <= now)
    .map((c) => ({
      questionId: c.questionId,
      conceptId: c.conceptId,
      due: c.due,
      overdueDays: Math.floor((now - c.due) / DAY_MS),
      lapses: c.lapses,
      reps: c.reps,
      fsrsState: c.fsrsState,
    }))
    .sort((a, b) => a.due - b.due || compareStrings(a.questionId, b.questionId));
}

// ---------------------------------------------------------------- concepts to work on

export interface WeakConcept {
  conceptId: string;
  level: MasteryLevel;
  score: number;
  /** 1 minus the score: how far the concept is from fully secure. */
  weakness: number;
  retention: number;
  /** Prerequisites that are not yet Practising. While any exist the concept should wait. */
  blockedBy: string[];
  /** Length of the longest chain of unmet prerequisites beneath this concept. */
  depth: number;
}

type Prerequisites = ReadonlyMap<string, readonly string[]>;

function prerequisitesOf(pack: Pick<Pack, "concepts">): Prerequisites {
  return new Map(pack.concepts.map((c) => [c.id, c.prerequisites]));
}

function unmetPrerequisites(
  conceptId: string,
  prerequisites: Prerequisites,
  levels: ReadonlyMap<string, MasteryLevel>,
): string[] {
  return (prerequisites.get(conceptId) ?? []).filter((p) => (levels.get(p) ?? 0) < PLAN.prerequisiteLevel);
}

function unmetDepth(
  conceptId: string,
  prerequisites: Prerequisites,
  levels: ReadonlyMap<string, MasteryLevel>,
  visiting: Set<string> = new Set(),
): number {
  if (visiting.has(conceptId)) return 0; // a prerequisite cycle: stop rather than loop
  visiting.add(conceptId);
  let depth = 0;
  for (const p of unmetPrerequisites(conceptId, prerequisites, levels)) {
    depth = Math.max(depth, 1 + unmetDepth(p, prerequisites, levels, visiting));
  }
  visiting.delete(conceptId);
  return depth;
}

function levelMap(views: readonly MasteryView[]): Map<string, MasteryLevel> {
  return new Map(views.map((v) => [v.conceptId, v.level]));
}

/**
 * Concepts the learner has started but not yet secured (level 1 or 2 at `now`), ordered so that a
 * concept never comes before the prerequisites it is waiting for: fewest unmet prerequisites first, then
 * weakest first.
 */
export function weakConcepts(state: PackState, pack: Pick<Pack, "concepts">, now: number): WeakConcept[] {
  const views = masteryByConcept(state, pack, now);
  const levels = levelMap(views);
  const prerequisites = prerequisitesOf(pack);
  return views
    .filter((v) => v.evidence.lastSeen !== null && v.level <= 2)
    .map((v) => ({
      conceptId: v.conceptId,
      level: v.level,
      score: v.score,
      weakness: 1 - v.score,
      retention: v.retention,
      blockedBy: unmetPrerequisites(v.conceptId, prerequisites, levels),
      depth: unmetDepth(v.conceptId, prerequisites, levels),
    }))
    .sort((a, b) => a.depth - b.depth || b.weakness - a.weakness || compareStrings(a.conceptId, b.conceptId));
}

/** Concepts with no study events whose prerequisites are all at least Practising, in pack order. */
export function readyNewConcepts(state: PackState, pack: Pick<Pack, "concepts">, now: number): string[] {
  const views = masteryByConcept(state, pack, now);
  const levels = levelMap(views);
  const prerequisites = prerequisitesOf(pack);
  return views
    .filter((v) => v.evidence.lastSeen === null && unmetPrerequisites(v.conceptId, prerequisites, levels).length === 0)
    .map((v) => v.conceptId);
}

// ---------------------------------------------------------------- plan inputs

export type PlanKind = "cards" | "learn" | "practise" | "review";

export type PlanReasonCode = "cards_due" | "weak_concept" | "fading" | "next_new_concept";

export interface PlanReason {
  code: PlanReasonCode;
  /** Plain English default. The on-device model may reword it. */
  text: string;
  params: Record<string, number | string | string[]>;
}

export interface PlanItem {
  kind: PlanKind;
  /** Concepts this item covers: one for learn, practise and review; the cards' concepts for cards. */
  conceptIds: string[];
  /** Questions to use: cards due for `cards`, suggested practice questions otherwise. */
  questionIds: string[];
  minutes: number;
  /** Higher is more urgent. Items are ranked by this. */
  priority: number;
  reason: PlanReason;
}

export interface PlanInputs {
  asOf: number;
  minutesAvailable: number;
  /** Items that fit in the time, most important first. */
  items: PlanItem[];
  totalMinutes: number;
  /** Ranked items that did not fit, kept so the planner can offer "do a bit more". */
  deferred: PlanItem[];
  /** Concepts waiting for an earlier concept, with what they wait for. */
  blocked: { conceptId: string; blockedBy: string[] }[];
  dueCardCount: number;
  streak: StreakInfo;
}

/** Practice questions for a concept: never attempted first, then missed, then least recently seen. */
function questionsFor(state: PackState, pack: Pick<Pack, "questions">, conceptId: string): string[] {
  const records = state.concepts[conceptId]?.questions ?? {};
  const rank = (id: string): number => {
    const r = records[id];
    if (r === undefined) return 0;
    return r.lastOutcome === "correct" ? 2 : 1;
  };
  return pack.questions
    .filter((q) => q.conceptIds.includes(conceptId))
    .map((q, index) => ({ id: q.id, index, rank: rank(q.id), lastTs: records[q.id]?.lastTs ?? 0 }))
    .sort((a, b) => a.rank - b.rank || a.lastTs - b.lastTs || a.index - b.index)
    .slice(0, PLAN.maxQuestionsPerItem)
    .map((q) => q.id);
}

/** The concept's name for a sentence a learner reads, or a plain stand-in when the pack has no such concept. */
const titleOf = (pack: Pick<Pack, "concepts">, conceptId: string): string => pack.concepts.find((c) => c.id === conceptId)?.title ?? "this concept";

/**
 * Why a concept being worked on is on the plan, in a sentence a learner can read. `level` is the concept's own mastery level (0 to
 * 4, see LEVEL_NAMES), not a count of concepts: a weak concept is one that has been seen and is not yet Secure (level 1 or 2).
 */
export function weakText(title: string, level: MasteryLevel): string {
  return level <= 1 ? `You've only just started ${title}, so it needs more work.` : `You're getting there with ${title}, but it isn't secure yet.`;
}

/** Why a secure concept is back on the plan: a plain count of days, not a score. */
export function fadingText(title: string, daysSince: number): string {
  const days = Math.max(0, Math.round(daysSince));
  if (days === 0) return `${title} is starting to fade: it has not been practised recently.`;
  return `You haven't practised ${title} for ${days} ${days === 1 ? "day" : "days"}, so it is starting to fade.`;
}

function kindForLevel(level: MasteryLevel): Exclude<PlanKind, "cards"> {
  return level <= 1 ? "learn" : level === 2 ? "practise" : "review";
}

const MINUTES: Record<Exclude<PlanKind, "cards">, number> = {
  learn: PLAN.minutesLearn,
  practise: PLAN.minutesPractise,
  review: PLAN.minutesReview,
};

/**
 * Rank what to study next. Order: due flashcards, then weak concepts (prerequisites before dependants),
 * then secure concepts that are fading, then new concepts that are ready. Items fill `minutesAvailable`;
 * the rest are returned as `deferred`. The top item is always included, even if it is longer than the time.
 * This function only ranks and explains; wording is left to the caller.
 */
export function planInputs(state: PackState, pack: Pack, now: number, minutesAvailable: number): PlanInputs {
  const views = masteryByConcept(state, pack, now);
  const candidates: PlanItem[] = [];

  const due = dueCards(state, now);
  if (due.length > 0) candidates.push(cardsItem(due, 0, due.length));

  const weak = weakConcepts(state, pack, now);
  const blocked = blockedConcepts(state, pack, now);
  const unlocks = (conceptId: string): string[] =>
    blocked.filter((b) => b.blockedBy.includes(conceptId)).map((b) => b.conceptId);

  for (const w of weak.filter((x) => x.blockedBy.length === 0)) {
    candidates.push({
      kind: kindForLevel(w.level),
      conceptIds: [w.conceptId],
      questionIds: questionsFor(state, pack, w.conceptId),
      minutes: MINUTES[kindForLevel(w.level)],
      priority: 60 + 30 * w.weakness,
      reason: {
        code: "weak_concept",
        text: weakText(titleOf(pack, w.conceptId), w.level),
        params: { level: w.level, score: w.score, unlocks: unlocks(w.conceptId) },
      },
    });
  }

  for (const v of views) {
    if (v.level >= 3 && v.retention < PLAN.reviewRetentionBelow) {
      const daysSince = Math.floor((now - (v.evidence.lastAttempt ?? now)) / DAY_MS);
      candidates.push({
        kind: "review",
        conceptIds: [v.conceptId],
        questionIds: questionsFor(state, pack, v.conceptId),
        minutes: MINUTES.review,
        priority: 30 + 20 * (1 - v.retention),
        reason: {
          code: "fading",
          text: fadingText(titleOf(pack, v.conceptId), daysSince),
          params: { level: v.level, daysSince, retention: v.retention },
        },
      });
    }
  }

  readyNewConcepts(state, pack, now).forEach((conceptId, index) => {
    candidates.push({
      kind: "learn",
      conceptIds: [conceptId],
      questionIds: questionsFor(state, pack, conceptId),
      minutes: MINUTES.learn,
      priority: 40 - Math.min(index, 20) * 0.5,
      reason: {
        code: "next_new_concept",
        text: `${titleOf(pack, conceptId)} is next: everything it builds on is in place.`,
        params: { unlocks: unlocks(conceptId) },
      },
    });
  });

  candidates.sort(
    (a, b) => b.priority - a.priority || compareStrings(a.conceptIds.join(","), b.conceptIds.join(",")) || compareStrings(a.kind, b.kind),
  );

  const items: PlanItem[] = [];
  const deferred: PlanItem[] = [];
  let total = 0;
  for (const item of candidates) {
    const room = minutesAvailable - total;
    let placed: PlanItem | null = null;
    if (item.minutes <= room) placed = item;
    else if (item.kind === "cards") {
      // Take as many cards as fit and have ids listed; the top item always gets at least one card.
      const count = Math.min(Math.floor(room / PLAN.minutesPerCard) || (items.length === 0 ? 1 : 0), item.questionIds.length);
      if (count >= 1) {
        placed = cardsItem(due, 0, count);
        const rest = cardsItem(due, count, due.length - count, item.priority);
        deferred.push(rest);
      }
    } else if (items.length === 0) placed = item;
    if (placed !== null) {
      items.push(placed);
      total += placed.minutes;
    }
    if (placed === null) deferred.push(item);
  }

  return {
    asOf: now,
    minutesAvailable,
    items,
    totalMinutes: total,
    deferred,
    blocked,
    dueCardCount: due.length,
    streak: streak(state, now),
  };
}

/** Every concept still waiting for an earlier concept, in pack order, with what it waits for. */
export function blockedConcepts(
  state: PackState,
  pack: Pick<Pack, "concepts">,
  now: number,
): { conceptId: string; blockedBy: string[] }[] {
  const levels = levelMap(masteryByConcept(state, pack, now));
  const prerequisites = prerequisitesOf(pack);
  return pack.concepts
    .map((c) => ({ conceptId: c.id, blockedBy: unmetPrerequisites(c.id, prerequisites, levels) }))
    .filter((b) => b.blockedBy.length > 0);
}

/** A cards item for `count` due cards starting at `from`. Its count, minutes and ids describe only those cards. */
function cardsItem(due: readonly DueCard[], from: number, count: number, priority?: number): PlanItem {
  const part = due.slice(from, from + count);
  const listed = part.slice(0, PLAN.maxCardsListed);
  const oldest = part[0]?.overdueDays ?? 0;
  return {
    kind: "cards",
    conceptIds: [...new Set(listed.map((c) => c.conceptId))].sort(),
    questionIds: listed.map((c) => c.questionId),
    minutes: count * PLAN.minutesPerCard,
    priority: priority ?? 100 + Math.min(10, oldest),
    reason: {
      code: "cards_due",
      text: `${count} flashcard${count === 1 ? " is" : "s are"} due for review.`,
      params: { count, oldestOverdueDays: oldest },
    },
  };
}
