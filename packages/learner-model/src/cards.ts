import { Rating, State, createEmptyCard, fsrs, generatorParameters, type Card, type Grade } from "ts-fsrs";
import type { StudyEvent } from "@learning-os/schema";
import type { CardState } from "./types";

/** Fixed scheduler settings. Fuzz is off so that every device computes exactly the same due dates. */
const scheduler = fsrs(generatorParameters({ enable_fuzz: false }));

export function newCard(questionId: string, conceptId: string, ts: number): CardState {
  return fromFsrs(questionId, conceptId, createEmptyCard(new Date(ts)));
}

function fromFsrs(questionId: string, conceptId: string, c: Card): CardState {
  return {
    questionId,
    conceptId,
    fsrsState: c.state as 0 | 1 | 2 | 3,
    due: c.due.getTime(),
    stability: c.stability,
    difficulty: c.difficulty,
    scheduledDays: c.scheduled_days,
    learningSteps: c.learning_steps,
    reps: c.reps,
    lapses: c.lapses,
    lastReview: c.last_review ? c.last_review.getTime() : null,
  };
}

function toFsrs(c: CardState): Card {
  const card: Card = {
    due: new Date(c.due),
    stability: c.stability,
    difficulty: c.difficulty,
    scheduled_days: c.scheduledDays,
    learning_steps: c.learningSteps,
    reps: c.reps,
    lapses: c.lapses,
    state: c.fsrsState as State,
  };
  if (c.lastReview !== null) card.last_review = new Date(c.lastReview);
  return card;
}

/**
 * Map a review event to an FSRS rating. The event schema has no four-button rating, so:
 * incorrect is Again, partial is Hard, correct is Good, and correct with confidence of 0.85 or more is Easy.
 * An event with outcome "none" carries no rating and returns null.
 */
export function ratingFor(event: Pick<StudyEvent, "outcome" | "confidence">): Grade | null {
  if (event.outcome === "incorrect") return Rating.Again;
  if (event.outcome === "partial") return Rating.Hard;
  if (event.outcome === "correct") {
    return event.confidence !== undefined && event.confidence >= 0.85 ? Rating.Easy : Rating.Good;
  }
  return null;
}

/** Schedule the next review of a card. */
export function reviewCard(card: CardState, rating: Grade, ts: number): CardState {
  const { card: next } = scheduler.next(toFsrs(card), new Date(ts), rating);
  return fromFsrs(card.questionId, card.conceptId, next);
}

/** Preview the due date after each rating, for button labels on the Cards screen. */
export function previewIntervals(card: CardState, ts: number): Record<"again" | "hard" | "good" | "easy", number> {
  const log = scheduler.repeat(toFsrs(card), new Date(ts));
  return {
    again: log[Rating.Again].card.due.getTime(),
    hard: log[Rating.Hard].card.due.getTime(),
    good: log[Rating.Good].card.due.getTime(),
    easy: log[Rating.Easy].card.due.getTime(),
  };
}
