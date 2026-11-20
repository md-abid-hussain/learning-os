import { describe, expect, it } from "vitest";
import { MASTERY } from "./params";
import { applyAttempt, levelOf, masteryOf, retention } from "./mastery";
import { applyEvent, emptyState, replay } from "./state";
import { DAY, T0, answer, ev } from "./test-utils";

const scoreOf = (events: ReturnType<typeof answer>[], conceptId = "c1") =>
  replay(events, { packId: "pack1" }).concepts[conceptId]?.score ?? 0;

describe("credit per answer", () => {
  it("correct, partial and incorrect move the score toward 1, 0.5 and 0", () => {
    expect(scoreOf([answer("correct")])).toBeCloseTo(0.35, 10);
    expect(scoreOf([answer("partial")])).toBeCloseTo(0.175, 10);
    expect(scoreOf([answer("incorrect")])).toBe(0);
  });

  it("repeated correct answers approach 1 but never exceed it", () => {
    const events = Array.from({ length: 30 }, (_, i) => answer("correct", { ts: T0 + i * 1000, id: `r${i}` }));
    const score = scoreOf(events);
    expect(score).toBeGreaterThan(0.99);
    expect(score).toBeLessThanOrEqual(1);
  });

  it("a wrong answer after a strong run lowers the score", () => {
    const run = Array.from({ length: 5 }, (_, i) => answer("correct", { ts: T0 + i * 1000, id: `s${i}` }));
    const before = scoreOf(run);
    const after = scoreOf([...run, answer("incorrect", { ts: T0 + 9000, id: "s-wrong" })]);
    expect(after).toBeCloseTo(before * (1 - MASTERY.weight), 10);
  });

  it("an answer with outcome none is not graded and changes no score or attempt count", () => {
    const state = replay([answer("none")], { packId: "pack1" });
    expect(state.concepts["c1"]?.score).toBe(0);
    expect(state.concepts["c1"]?.evidence.attempts).toBe(0);
    expect(state.concepts["c1"]?.evidence.lastSeen).toBe(T0);
  });
});

describe("hints", () => {
  it("each hint used on a question removes a quarter of the credit for its next answer", () => {
    for (const hints of [0, 1, 2, 3]) {
      const events = [
        ...Array.from({ length: hints }, (_, i) => ev({ type: "hint_used", questionId: "q1", ts: T0 + i })),
        answer("correct", { ts: T0 + 10 }),
      ];
      expect(scoreOf(events)).toBeCloseTo(0.35 * (1 - 0.25 * hints), 10);
    }
  });

  it("hints beyond the third take no further credit", () => {
    const events = [
      ...Array.from({ length: 5 }, (_, i) => ev({ type: "hint_used", questionId: "q1", ts: T0 + i })),
      answer("correct", { ts: T0 + 10 }),
    ];
    expect(scoreOf(events)).toBeCloseTo(0.35 * 0.25, 10);
  });

  it("hints are tracked per question and cleared once the question is answered", () => {
    const state = replay(
      [
        ev({ type: "hint_used", questionId: "q1", ts: T0 }),
        ev({ type: "hint_used", questionId: "q2", ts: T0 + 1 }),
        answer("correct", { ts: T0 + 2 }),
        answer("correct", { ts: T0 + 3, questionId: "q1" }),
      ],
      { packId: "pack1" },
    );
    expect(state.concepts["c1"]?.pending).toEqual({ q2: { hints: 1, solutionViewed: false } });
    // the first answer used one hint (0.2625), the second used none (0.2625 + 0.35 * (1 - 0.2625))
    expect(state.concepts["c1"]?.score).toBeCloseTo(0.2625 + 0.35 * (1 - 0.2625), 10);
    expect(state.concepts["c1"]?.evidence.hintsUsed).toBe(2);
  });

  it("a hint with no question still counts as evidence but lowers no credit", () => {
    const events = [ev({ type: "hint_used", ts: T0 }), answer("correct", { ts: T0 + 1 })];
    expect(scoreOf(events)).toBeCloseTo(0.35, 10);
    expect(replay(events, { packId: "pack1" }).concepts["c1"]?.evidence.hintsUsed).toBe(1);
  });
});

describe("viewing the full solution", () => {
  it("caps the credit of the next answer to that question at a quarter", () => {
    const events = [ev({ type: "solution_viewed", questionId: "q1", ts: T0 }), answer("correct", { ts: T0 + 1 })];
    expect(scoreOf(events)).toBeCloseTo(0.35 * 0.25, 10);
  });

  it("is not an answer by itself: score stays put and the view is counted", () => {
    const state = replay([ev({ type: "solution_viewed", questionId: "q1" })], { packId: "pack1" });
    expect(state.concepts["c1"]?.score).toBe(0);
    expect(state.concepts["c1"]?.evidence.solutionsViewed).toBe(1);
    expect(state.concepts["c1"]?.evidence.attempts).toBe(0);
  });

  it("combined with hints, the smaller credit applies", () => {
    const events = [
      ev({ type: "hint_used", questionId: "q1", ts: T0 }),
      ev({ type: "hint_used", questionId: "q1", ts: T0 + 1 }),
      ev({ type: "solution_viewed", questionId: "q1", ts: T0 + 2 }),
      answer("correct", { ts: T0 + 3 }),
    ];
    // two hints leave 0.5, the solution caps at 0.25
    expect(scoreOf(events)).toBeCloseTo(0.35 * 0.25, 10);
  });
});

describe("confidence", () => {
  it("is the grader's confidence in its grade, so it never changes the score", () => {
    const base = scoreOf([answer("correct", { id: "cf0" })]);
    for (const confidence of [0, 0.1, 0.5, 0.95, 1]) {
      expect(scoreOf([answer("correct", { id: "cf1", confidence })])).toBe(base);
    }
    const run = [answer("correct", { id: "cf2" })];
    const wrong = scoreOf([...run, answer("incorrect", { ts: T0 + 5, id: "cf3" })]);
    expect(scoreOf([...run, answer("incorrect", { ts: T0 + 5, id: "cf4", confidence: 0.99 })])).toBe(wrong);
  });
});

describe("time decay", () => {
  it("keeps the score for the grace period, then halves it every 30 days", () => {
    expect(retention(T0, T0 + 3 * DAY)).toBe(1);
    expect(retention(T0, T0 + 33 * DAY)).toBeCloseTo(0.5, 10);
    expect(retention(T0, T0 + 63 * DAY)).toBeCloseTo(0.25, 10);
  });

  it("never decays before the first event, or when now is earlier than the last event", () => {
    expect(retention(null, T0)).toBe(1);
    expect(retention(T0, T0 - 5 * DAY)).toBe(1);
  });

  it("masteryOf applies decay at the requested time without changing stored state", () => {
    const events = Array.from({ length: 6 }, (_, i) => answer("correct", { ts: T0 + i, id: `d${i}` }));
    const state = replay(events, { packId: "pack1" });
    const fresh = masteryOf("c1", state.concepts["c1"], T0 + 1000);
    const later = masteryOf("c1", state.concepts["c1"], T0 + 33 * DAY);
    expect(later.score).toBeCloseTo(fresh.score * 0.5, 6);
    expect(later.retention).toBeCloseTo(0.5, 6);
    expect(fresh.level).toBe(4);
    expect(later.level).toBe(2);
    expect(state.concepts["c1"]?.score).toBe(fresh.score);
  });

  it("is applied up to each answer's own timestamp before the new answer counts", () => {
    const first = answer("correct", { ts: T0, id: "t1" });
    const second = answer("correct", { ts: T0 + 33 * DAY, id: "t2" });
    const score = scoreOf([first, second]);
    // 0.35 decays to 0.175, then moves 35% of the way to 1
    expect(score).toBeCloseTo(0.175 + 0.35 * (1 - 0.175), 10);
  });

  it("runs from the last graded attempt: reading explanations, hints or solutions does not stop fading", () => {
    const answered = Array.from({ length: 6 }, (_, i) => answer("correct", { ts: T0 + i, id: `f${i}` }));
    const touched = [
      ...answered,
      ev({ type: "explained", ts: T0 + 10 * DAY }),
      ev({ type: "hint_used", questionId: "q9", ts: T0 + 20 * DAY }),
      ev({ type: "solution_viewed", questionId: "q9", ts: T0 + 30 * DAY }),
    ];
    const plain = replay(answered, { packId: "pack1" });
    const withReading = replay(touched, { packId: "pack1" });
    const at = T0 + 40 * DAY;
    expect(masteryOf("c1", withReading.concepts["c1"], at).score).toBe(masteryOf("c1", plain.concepts["c1"], at).score);
    expect(masteryOf("c1", withReading.concepts["c1"], at).retention).toBeLessThan(0.5);
    // the reading still counts as activity for "last active"
    expect(withReading.concepts["c1"]?.evidence.lastSeen).toBe(T0 + 30 * DAY);
    expect(withReading.concepts["c1"]?.evidence.lastAttempt).toBe(T0 + 5);
  });

  it("is not applied again by later non-answer events", () => {
    const a = replay([answer("correct", { ts: T0 }), ev({ type: "explained", ts: T0 + 40 * DAY })], { packId: "pack1" });
    expect(a.concepts["c1"]?.score).toBe(0.35);
  });
});

describe("levels", () => {
  it("is Not started with no events, Introduced after only explaining or a wrong answer", () => {
    expect(masteryOf("c1", undefined, T0).level).toBe(0);
    expect(masteryOf("c1", undefined, T0).levelName).toBe("Not started");
    const explained = replay([ev({ type: "explained" })], { packId: "pack1" });
    expect(masteryOf("c1", explained.concepts["c1"], T0).level).toBe(1);
    expect(masteryOf("c1", explained.concepts["c1"], T0).levelName).toBe("Introduced");
    expect(masteryOf("c1", replay([answer("incorrect")], { packId: "pack1" }).concepts["c1"], T0).level).toBe(1);
  });

  it("uses the documented thresholds and minimum attempts", () => {
    expect(levelOf(0.34, 10, true)).toBe(1);
    expect(levelOf(0.35, 1, true)).toBe(2);
    expect(levelOf(0.7, 2, true)).toBe(2);
    expect(levelOf(0.7, 3, true)).toBe(3);
    expect(levelOf(0.9, 4, true)).toBe(3);
    expect(levelOf(0.9, 5, true)).toBe(4);
    expect(levelOf(0, 0, false)).toBe(0);
  });

  it("one correct answer is Practising, five in a row is Mastered", () => {
    const events = Array.from({ length: 6 }, (_, i) => answer("correct", { ts: T0 + i, id: `m${i}` }));
    expect(masteryOf("c1", replay(events.slice(0, 1), { packId: "pack1" }).concepts["c1"], T0 + 10).level).toBe(2);
    expect(masteryOf("c1", replay(events, { packId: "pack1" }).concepts["c1"], T0 + 10).level).toBe(4);
  });
});

describe("evidence", () => {
  it("counts attempts, correct, partial, incorrect, explained and last seen", () => {
    const state = replay(
      [
        ev({ type: "explained", ts: T0 }),
        answer("correct", { ts: T0 + 1 }),
        answer("partial", { ts: T0 + 2, questionId: "q2" }),
        answer("incorrect", { ts: T0 + 3, questionId: "q3" }),
      ],
      { packId: "pack1" },
    );
    expect(state.concepts["c1"]?.evidence).toEqual({
      attempts: 3,
      correct: 1,
      partial: 1,
      incorrect: 1,
      hintsUsed: 0,
      solutionsViewed: 0,
      explained: 1,
      cardReviews: 0,
      lastSeen: T0 + 3,
      lastAttempt: T0 + 3,
    });
  });

  it("remembers first and last outcome and attempt count per question", () => {
    const state = replay(
      [answer("incorrect", { ts: T0 }), answer("correct", { ts: T0 + 5 }), answer("partial", { ts: T0 + 9 })],
      { packId: "pack1" },
    );
    expect(state.concepts["c1"]?.questions["q1"]).toEqual({
      attempts: 3,
      firstOutcome: "incorrect",
      lastOutcome: "partial",
      lastTs: T0 + 9,
    });
  });

  it("applyAttempt clamps to the 0 to 1 range", () => {
    expect(applyAttempt(0.9, 5, 1)).toBe(1);
    expect(applyAttempt(0.1, -5, 1)).toBe(0);
  });

  it("emptyState starts with no concepts, cards or events", () => {
    const state = emptyState("p", { tzOffsetMinutes: 330 });
    expect(state).toMatchObject({ packId: "p", eventCount: 0, eventWatermark: null, config: { tzOffsetMinutes: 330 } });
    expect(applyEvent(state, ev({ type: "explained", packId: "p" })).eventCount).toBe(1);
  });
});
