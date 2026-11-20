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
 * The FSRS rating of a review event: the button the learner pressed (`rating`) when the event has one,
 * otherwise derived from the outcome: incorrect is Again, partial is Hard, correct is Good.
 * An event with neither returns null and is not scheduled. `confidence` is the grader's, so it is not used.
 */
export function ratingFor(event: Pick<StudyEvent, "outcome" | "rating">): Grade | null {
  if (event.rating !== undefined) return event.rating;
  if (event.outcome === "incorrect") return Rating.Again;
  if (event.outcome === "partial") return Rating.Hard;
  if (event.outcome === "correct") return Rating.Good;
  return null;
}

/** The graded outcome a button press stands for, when the event carries no outcome of its own. */
export function outcomeForRating(rating: Grade): "correct" | "partial" | "incorrect" {
  return rating === Rating.Again ? "incorrect" : rating === Rating.Hard ? "partial" : "correct";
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
