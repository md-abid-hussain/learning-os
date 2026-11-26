import { isKnownEventType, type StudyEvent } from "@learning-os/schema";
import { newCard, outcomeForRating, ratingFor, reviewCard } from "./cards";
import { applyAttempt, attemptEffect, emptyConcept, retention } from "./mastery";
import { compareKeys, keyOf, mergeEventLists } from "./order";
import { DAY_MS, MODEL_VERSION, RECENT_ID_WINDOW } from "./params";
import type { ConceptState, DayActivity, GradedOutcome, PackState, PendingAssist, ReplayConfig } from "./types";

/** Thrown when an event sorts at or before the state's watermark and is not a known duplicate. */
export class OutOfOrderEventError extends Error {
  constructor(readonly eventId: string) {
    super(`Event ${eventId} sorts before the last applied event; rebuild the state with replay()`);
    this.name = "OutOfOrderEventError";
  }
}

export interface ReplayOptions {
  /** Pack to build state for. Events of other packs are ignored. Inferred when all events share one pack. */
  packId?: string;
  /** Minutes east of UTC that decide which calendar day an event counts for. Defaults to 0 (UTC). */
  tzOffsetMinutes?: number;
}

export function emptyState(packId: string, config: Partial<ReplayConfig> = {}): PackState {
  return {
    modelVersion: MODEL_VERSION,
    packId,
    config: { tzOffsetMinutes: config.tzOffsetMinutes ?? 0 },
    concepts: {},
    cards: {},
    days: {},
    eventCount: 0,
    eventWatermark: null,
    recentIds: [],
  };
}

export function cloneState(state: PackState): PackState {
  return structuredClone(state);
}

function dayActivity(state: PackState, ts: number): DayActivity {
  const day = String(Math.floor((ts + state.config.tzOffsetMinutes * 60_000) / DAY_MS));
  return (state.days[day] ??= {
    events: 0,
    answered: 0,
    correct: 0,
    firstTimeCorrect: 0,
    cardReviews: 0,
    hintsUsed: 0,
    durationMs: 0,
  });
}

function ensureCard(state: PackState, questionId: string | undefined, conceptId: string, ts: number): void {
  if (questionId !== undefined && !(questionId in state.cards)) {
    state.cards[questionId] = newCard(questionId, conceptId, ts);
  }
}

/** Count one graded attempt and move the score. Time decay runs from the previous graded attempt. */
function recordAttempt(concept: ConceptState, outcome: GradedOutcome, assist: PendingAssist, ts: number): void {
  const ev = concept.evidence;
  const { credit, weight } = attemptEffect(outcome, assist);
  concept.score = applyAttempt(concept.score * retention(ev.lastAttempt, ts), credit, weight);
  ev.lastAttempt = ts;
  ev.attempts += 1;
  ev[outcome] += 1;
}

const NO_ASSIST = { hints: 0, solutionViewed: false } as const;

/** Apply one event in place. The caller guarantees replay order and uniqueness. */
function applyInPlace(state: PackState, event: StudyEvent): void {
  if (event.type === "voided" || !isKnownEventType(event.type)) {
    // A void changes nothing when it is folded: `replay` leaves its target out. An event type from a newer app is a no-op too.
    // Neither is a learner interaction, so neither is counted; both stay in the log and move the watermark.
    state.eventWatermark = keyOf(event);
    state.recentIds.push(event.id);
    if (state.recentIds.length > RECENT_ID_WINDOW) state.recentIds.shift();
    return;
  }
  if (event.type === "card_removed") {
    // The learner dropped this question's card. Only the card (its schedule) goes: the answers and reviews that made it, and the
    // days they count for, stay. A later miss on the question makes a new card. Not a learner interaction, so not counted.
    if (event.questionId !== undefined) {
      delete state.cards[event.questionId];
      const owner = state.concepts[event.conceptId];
      if (owner) delete owner.pending[event.questionId];
    }
    state.eventWatermark = keyOf(event);
    state.recentIds.push(event.id);
    if (state.recentIds.length > RECENT_ID_WINDOW) state.recentIds.shift();
    return;
  }
  const concept = (state.concepts[event.conceptId] ??= emptyConcept());
  const ev = concept.evidence;
  const q = event.questionId;
  const day = dayActivity(state, event.ts);

  ev.lastSeen = event.ts;
  day.events += 1;
  day.durationMs += event.durationMs ?? 0;
  if (event.ranOn === "device") day.aiDevice = (day.aiDevice ?? 0) + 1;
  else if (event.ranOn === "cloud") day.aiCloud = (day.aiCloud ?? 0) + 1;

  switch (event.type) {
    case "explained":
      ev.explained += 1;
      break;
    case "hint_used": {
      ev.hintsUsed += 1;
      day.hintsUsed += 1;
      if (q !== undefined) {
        const pending = (concept.pending[q] ??= { hints: 0, solutionViewed: false });
        pending.hints += 1;
      }
      break;
    }
    case "solution_viewed": {
      ev.solutionsViewed += 1;
      if (q !== undefined) {
        const pending = (concept.pending[q] ??= { hints: 0, solutionViewed: false });
        pending.solutionViewed = true;
        ensureCard(state, q, event.conceptId, event.ts);
      }
      break;
    }
    case "answered": {
      if (event.outcome === "none") break;
      const outcome = event.outcome;
      const assist = (q !== undefined ? concept.pending[q] : undefined) ?? NO_ASSIST;
      recordAttempt(concept, outcome, assist, event.ts);
      day.answered += 1;
      if (outcome === "correct") day.correct += 1;
      if (q !== undefined) {
        const prior = concept.questions[q];
        if (prior === undefined && outcome === "correct") day.firstTimeCorrect += 1;
        concept.questions[q] = {
          attempts: (prior?.attempts ?? 0) + 1,
          firstOutcome: prior?.firstOutcome ?? outcome,
          lastOutcome: outcome,
          lastTs: event.ts,
        };
        delete concept.pending[q];
        if (outcome !== "correct") ensureCard(state, q, event.conceptId, event.ts);
      }
      break;
    }
    case "card_reviewed": {
      const rating = ratingFor(event);
      if (rating === null) break;
      const outcome = event.outcome === "none" ? outcomeForRating(rating) : event.outcome;
      if (q !== undefined) {
        const card = state.cards[q] ?? newCard(q, event.conceptId, event.ts);
        state.cards[q] = reviewCard(card, rating, event.ts);
      }
      recordAttempt(concept, outcome, NO_ASSIST, event.ts);
      ev.cardReviews += 1;
      day.cardReviews += 1;
      break;
    }
  }

  state.eventCount += 1;
  state.eventWatermark = keyOf(event);
  state.recentIds.push(event.id);
  if (state.recentIds.length > RECENT_ID_WINDOW) state.recentIds.shift();
}

/**
 * Apply one event and return the new state; the input is not modified.
 * A re-delivered event that is still in the recent-id window is ignored. An event that sorts before the
 * watermark and is not recognised as a duplicate cannot be applied incrementally and throws
 * OutOfOrderEventError: rebuild with replay().
 */
export function applyEvent(state: PackState, event: StudyEvent): PackState {
  if (event.packId !== state.packId) {
    throw new RangeError(`Event ${event.id} belongs to pack ${event.packId}, not ${state.packId}`);
  }
  const next = cloneState(state);
  if (next.recentIds.includes(event.id)) return next;
  // The effect of the event it takes back is already folded into the state and cannot be peeled off: rebuild from the log.
  if (event.type === "voided") throw new OutOfOrderEventError(event.id);
  if (next.eventWatermark !== null && compareKeys(keyOf(event), next.eventWatermark) <= 0) {
    throw new OutOfOrderEventError(event.id);
  }
  applyInPlace(next, event);
  return next;
}

/** Apply events that are already de-duplicated and sorted after the state's watermark, in place. */
export function applyOrdered(state: PackState, events: readonly StudyEvent[]): PackState {
  for (const event of events) applyInPlace(state, event);
  return state;
}

function resolvePackId(events: readonly StudyEvent[], options: ReplayOptions): string {
  if (options.packId !== undefined) return options.packId;
  const first = events[0];
  if (first === undefined) throw new RangeError("replay() needs options.packId when there are no events");
  if (events.some((e) => e.packId !== first.packId)) {
    throw new RangeError("replay() got events from several packs; use replayByPack()");
  }
  return first.packId;
}

/**
 * Derive a pack's state from its events. Order and duplicates in the input do not matter: events are
 * de-duplicated by id and applied in (ts, deviceId, id) order.
 */
export function replay(events: readonly StudyEvent[], options: ReplayOptions = {}): PackState {
  const packId = resolvePackId(events, options);
  const state = emptyState(packId, options);
  return applyOrdered(state, withoutVoided(mergeEventLists(events.filter((e) => e.packId === packId))));
}

/**
 * The events a replay folds: everything except the events that a `voided` event points at. A void whose target is another void,
 * or is not in the log, does nothing. A void counts only if it sorts after its target (the app writes it so: `notBefore`): one
 * that sorts at or before its target is rejected as a no-op. That is what keeps `restore` sound: a target that turns up late sorts
 * before the snapshot's watermark, so it forces a rebuild, instead of being folded in as if it had never been voided.
 */
export function withoutVoided(events: readonly StudyEvent[]): StudyEvent[] {
  const byId = new Map(events.map((e) => [e.id, e]));
  const gone = new Set<string>();
  for (const e of events) {
    if (e.type !== "voided" || e.voids === undefined) continue;
    const target = byId.get(e.voids);
    if (target === undefined || target.type === "voided") continue;
    if (compareKeys(keyOf(target), keyOf(e)) < 0) gone.add(target.id);
  }
  return gone.size === 0 ? [...events] : events.filter((e) => !gone.has(e.id));
}

/** Replay events of several packs at once. */
export function replayByPack(
  events: readonly StudyEvent[],
  options: Omit<ReplayOptions, "packId"> = {},
): Record<string, PackState> {
  const packIds = [...new Set(events.map((e) => e.packId))].sort();
  return Object.fromEntries(packIds.map((packId) => [packId, replay(events, { ...options, packId })]));
}
