import { describe, expect, it } from "vitest";
import { Rating } from "ts-fsrs";
import { newCard, outcomeForRating, previewIntervals, ratingFor, reviewCard } from "./cards";
import { dueCards } from "./plan";
import { replay } from "./state";
import { DAY, MIN, T0, answer, ev } from "./test-utils";

const review = (outcome: "correct" | "partial" | "incorrect" | "none", ts: number, extra = {}) =>
  ev({ type: "card_reviewed", questionId: "q1", outcome, ts, ...extra });

describe("rating", () => {
  it("uses the button pressed when the event has a rating", () => {
    for (const rating of [1, 2, 3, 4] as const) {
      expect(ratingFor({ outcome: "correct", rating })).toBe(rating);
      expect(ratingFor({ outcome: "none", rating })).toBe(rating);
    }
  });

  it("falls back to the outcome: incorrect Again, partial Hard, correct Good; none is unrated", () => {
    expect(ratingFor({ outcome: "incorrect" })).toBe(Rating.Again);
    expect(ratingFor({ outcome: "partial" })).toBe(Rating.Hard);
    expect(ratingFor({ outcome: "correct" })).toBe(Rating.Good);
    expect(ratingFor({ outcome: "none" })).toBeNull();
  });

  it("never treats the grader's confidence as an Easy press", () => {
    expect(ratingFor({ outcome: "correct", confidence: 0.99 } as never)).toBe(Rating.Good);
  });

  it("maps a button back to an outcome", () => {
    expect(outcomeForRating(Rating.Again)).toBe("incorrect");
    expect(outcomeForRating(Rating.Hard)).toBe("partial");
    expect(outcomeForRating(Rating.Good)).toBe("correct");
    expect(outcomeForRating(Rating.Easy)).toBe("correct");
  });
});

describe("card creation", () => {
  it("a wrong or partial answer creates a card that is due immediately", () => {
    for (const outcome of ["incorrect", "partial"] as const) {
      const state = replay([answer(outcome)], { packId: "pack1" });
      expect(state.cards["q1"]).toMatchObject({ questionId: "q1", conceptId: "c1", fsrsState: 0, due: T0, reps: 0 });
      expect(dueCards(state, T0).map((c) => c.questionId)).toEqual(["q1"]);
    }
  });

  it("a correct answer creates no card", () => {
    expect(replay([answer("correct")], { packId: "pack1" }).cards).toEqual({});
  });

  it("viewing the solution creates a card, but only when the event names a question", () => {
    expect(replay([ev({ type: "solution_viewed", questionId: "q1" })], { packId: "pack1" }).cards["q1"]).toBeDefined();
    expect(replay([ev({ type: "solution_viewed" })], { packId: "pack1" }).cards).toEqual({});
  });

  it("a later wrong answer does not reset a card that already exists", () => {
    const state = replay(
      [answer("incorrect", { ts: T0 }), review("correct", T0 + MIN), answer("incorrect", { ts: T0 + 2 * MIN })],
      { packId: "pack1" },
    );
    expect(state.cards["q1"]?.reps).toBe(1);
  });

  it("reviewing a question that has no card yet creates one", () => {
    const state = replay([review("correct", T0)], { packId: "pack1" });
    expect(state.cards["q1"]?.reps).toBe(1);
  });
});

describe("FSRS scheduling", () => {
  it("Again on a new card is due in a minute; Good moves it to ten minutes", () => {
    const again = replay([answer("incorrect"), review("incorrect", T0 + 1000)], { packId: "pack1" }).cards["q1"];
    expect(again?.due).toBe(T0 + 1000 + MIN);
    const good = replay([answer("incorrect"), review("correct", T0 + 1000)], { packId: "pack1" }).cards["q1"];
    expect(good?.due).toBe(T0 + 1000 + 10 * MIN);
    expect(good?.fsrsState).toBe(1);
  });

  it("graduates to a day-scale interval after the learning steps, and the interval grows with success", () => {
    const events = [
      answer("incorrect", { ts: T0 }),
      review("correct", T0 + MIN),
      review("correct", T0 + 12 * MIN),
    ];
    const card = replay(events, { packId: "pack1" }).cards["q1"];
    expect(card?.fsrsState).toBe(2);
    expect(card?.scheduledDays).toBeGreaterThanOrEqual(1);
    const next = replay([...events, review("correct", (card?.due ?? 0) + 1)], { packId: "pack1" }).cards["q1"];
    expect(next?.scheduledDays).toBeGreaterThan(card?.scheduledDays ?? 0);
    expect(next?.stability).toBeGreaterThan(card?.stability ?? 0);
    expect(next?.reps).toBe(3);
  });

  it("Again on a graduated card is a lapse and sends it to relearning", () => {
    const events = [
      answer("incorrect", { ts: T0 }),
      review("correct", T0 + MIN),
      review("correct", T0 + 12 * MIN),
    ];
    const graduated = replay(events, { packId: "pack1" }).cards["q1"];
    const lapsed = replay([...events, review("incorrect", (graduated?.due ?? 0) + 1)], { packId: "pack1" }).cards["q1"];
    expect(lapsed?.lapses).toBe(1);
    expect(lapsed?.fsrsState).toBe(3);
  });

  it("Easy gives a longer interval than Good, Hard a shorter one", () => {
    const base = newCard("q1", "c1", T0);
    const due = (rating: 1 | 2 | 3 | 4) => reviewCard(base, rating, T0 + MIN).due;
    expect(due(Rating.Easy)).toBeGreaterThan(due(Rating.Good));
    expect(due(Rating.Good)).toBeGreaterThan(due(Rating.Hard));
    expect(due(Rating.Hard)).toBeGreaterThan(due(Rating.Again));
  });

  it("previewIntervals reports the due time for each button, in order", () => {
    const p = previewIntervals(newCard("q1", "c1", T0), T0);
    expect(p.again).toBeLessThan(p.hard);
    expect(p.hard).toBeLessThan(p.good);
    expect(p.good).toBeLessThan(p.easy);
  });

  it("scheduling is deterministic: the same events always give the same card", () => {
    const events = [answer("incorrect"), review("correct", T0 + MIN), review("partial", T0 + 2 * DAY)];
    const a = replay(events, { packId: "pack1" }).cards["q1"];
    const b = replay([...events].reverse(), { packId: "pack1" }).cards["q1"];
    expect(a).toEqual(b);
  });

  it("a review with outcome none does not touch the schedule", () => {
    const state = replay([answer("incorrect"), review("none", T0 + MIN)], { packId: "pack1" });
    expect(state.cards["q1"]?.reps).toBe(0);
    expect(state.concepts["c1"]?.evidence.cardReviews).toBe(0);
  });

  it("a review without a question still counts toward mastery", () => {
    const state = replay([ev({ type: "card_reviewed", outcome: "correct" })], { packId: "pack1" });
    expect(state.concepts["c1"]?.evidence.cardReviews).toBe(1);
    expect(state.cards).toEqual({});
  });

  it("a review with a rating schedules by that button, and a rating alone still counts toward mastery", () => {
    const easy = replay([answer("incorrect"), review("correct", T0 + MIN, { rating: 4 })], { packId: "pack1" });
    const good = replay([answer("incorrect"), review("correct", T0 + MIN)], { packId: "pack1" });
    expect(easy.cards["q1"]?.fsrsState).toBe(2);
    expect(easy.cards["q1"]?.due).toBeGreaterThan(good.cards["q1"]?.due ?? 0);
    const ratingOnly = replay([review("none", T0, { rating: 1 })], { packId: "pack1" });
    expect(ratingOnly.cards["q1"]?.reps).toBe(1);
    expect(ratingOnly.concepts["c1"]?.evidence).toMatchObject({ attempts: 1, incorrect: 1, cardReviews: 1 });
    expect(replay([review("none", T0, { rating: 2 })], { packId: "pack1" }).concepts["c1"]?.evidence.partial).toBe(1);
  });

  it("card reviews count like answers for mastery, with no hint penalty", () => {
    const state = replay([review("correct", T0)], { packId: "pack1" });
    expect(state.concepts["c1"]?.score).toBeCloseTo(0.35, 10);
    expect(state.concepts["c1"]?.evidence.attempts).toBe(1);
  });
});

describe("due cards", () => {
  it("lists cards due at or before now, most overdue first, with overdue days", () => {
    const state = replay(
      [
        answer("incorrect", { ts: T0, questionId: "qa" }),
        answer("incorrect", { ts: T0 + 2 * DAY, questionId: "qb" }),
        answer("incorrect", { ts: T0 + 2 * DAY, questionId: "qc" }),
        review("correct", T0 + 3 * DAY, { questionId: "qa" }),
      ],
      { packId: "pack1" },
    );
    const due = dueCards(state, T0 + 3 * DAY + 11 * MIN);
    expect(due.map((c) => c.questionId)).toEqual(["qb", "qc", "qa"]);
    expect(due[0]?.overdueDays).toBe(1);
    expect(dueCards(state, T0 + 3 * DAY + 5 * MIN).map((c) => c.questionId)).toEqual(["qb", "qc"]);
    expect(dueCards(state, T0 - 1)).toEqual([]);
  });
});
