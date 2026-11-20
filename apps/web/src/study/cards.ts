import { dueCards, previewIntervals, type CardState, type PackState } from "@learning-os/learner-model";
import type { Pack, Question } from "@learning-os/schema";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** How long until a card comes back, in the words of the rating buttons: "under a minute", "10 minutes", "3 days". */
export function formatInterval(ms: number): string {
  if (ms < MINUTE) return "under a minute";
  if (ms < HOUR) return plural(Math.round(ms / MINUTE), "minute");
  if (ms < DAY) return plural(Math.round(ms / HOUR), "hour");
  if (ms < 30 * DAY) return plural(Math.round(ms / DAY), "day");
  if (ms < 365 * DAY) return plural(Math.round(ms / (30 * DAY)), "month");
  return plural(Math.round(ms / (365 * DAY)), "year");
}

export interface SessionCard {
  question: Question;
  card: CardState;
  conceptTitle: string;
}

export type Intervals = Record<"again" | "hard" | "good" | "easy", string>;

/** What each button would schedule, from the card's own FSRS state. The labels are the scheduler's output, not an estimate. */
export function intervalLabels(card: CardState, now: number): Intervals {
  const due = previewIntervals(card, now);
  return {
    again: formatInterval(due.again - now),
    hard: formatInterval(due.hard - now),
    good: formatInterval(due.good - now),
    easy: formatInterval(due.easy - now),
  };
}

/** Longest list one "Review anyway" session offers. */
export const ANYWAY_LIMIT = 20;

/**
 * The cards of one session. `due` is every card due now, most overdue first. `anyway` is the cards that are not due yet,
 * soonest first, for a learner who wants to go on. `conceptId` narrows both to one concept (Pack home's "Review").
 * A card whose question is no longer in the pack (a newer version dropped it) is left out.
 */
export function sessionCards(pack: Pack, state: PackState, now: number, mode: "due" | "anyway", conceptId?: string): SessionCard[] {
  const questions = new Map(pack.questions.map((q) => [q.id, q]));
  const titles = new Map(pack.concepts.map((c) => [c.id, c.title]));
  const make = (card: CardState): SessionCard | null => {
    const question = questions.get(card.questionId);
    if (!question || (conceptId && card.conceptId !== conceptId)) return null;
    return { question, card, conceptTitle: titles.get(card.conceptId) ?? "" };
  };
  const cards =
    mode === "due"
      ? dueCards(state, now).map((d) => state.cards[d.questionId]!)
      : Object.values(state.cards)
          .filter((c) => c.due > now)
          .sort((a, b) => a.due - b.due || (a.questionId < b.questionId ? -1 : 1));
  const out = cards.map(make).filter((c): c is SessionCard => c !== null);
  return mode === "anyway" ? out.slice(0, ANYWAY_LIMIT) : out;
}

/** The front and back of a card: the question, and the answer key. For multiple choice the answer is the right option. */
export function cardFace(question: Question): { front: string; back: string } {
  return { front: question.stem, back: question.answer };
}
