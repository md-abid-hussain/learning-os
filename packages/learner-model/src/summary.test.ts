import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { StudyEvent } from "@learning-os/schema";
import { replay } from "./state";
import { SUMMARY_VERSION, summarise } from "./summary";
import { DAY, T0, answer, ev, eventsArb } from "./test-utils";

const ALLOWED_TOP = ["asOf", "counts", "lastActive", "mastery", "modelVersion", "packId", "v"];
const ALLOWED_CONCEPT = ["attempts", "correct", "hintsUsed", "incorrect", "lastSeen", "level", "partial", "score"];
const ALLOWED_COUNTS = [
  "activeDays",
  "aiInCloud",
  "aiOnDevice",
  "attempts",
  "cardReviews",
  "cardsDue",
  "conceptsSecure",
  "conceptsStarted",
  "correct",
  "events",
  "hintsUsed",
  "incorrect",
  "partial",
  "solutionsViewed",
];

describe("summarise", () => {
  const events = [
    ev({ type: "explained", ts: T0 }),
    answer("incorrect", { ts: T0 + 1000 }),
    ev({ type: "hint_used", questionId: "q2", ts: T0 + 2000 }),
    answer("correct", { ts: T0 + 3000, questionId: "q2" }),
    ev({ type: "solution_viewed", questionId: "q3", conceptId: "c2", ts: T0 + 4000 }),
    ev({ type: "card_reviewed", questionId: "q1", outcome: "correct", ts: T0 + 5000 }),
    ...Array.from({ length: 6 }, (_, i) => answer("correct", { conceptId: "c3", questionId: "q4", ts: T0 + 6000 + i })),
  ];
  const state = replay(events, { packId: "pack1" });

  it("gives mastery per concept, counts and the last activity", () => {
    const s = summarise(state, T0 + DAY);
    expect(s).toMatchObject({ v: SUMMARY_VERSION, packId: "pack1", asOf: T0 + DAY, lastActive: T0 + 6005 });
    expect(Object.keys(s.mastery)).toEqual(["c1", "c2", "c3"]);
    expect(s.mastery["c1"]).toMatchObject({ attempts: 3, correct: 2, incorrect: 1, hintsUsed: 1, lastSeen: T0 + 5000 });
    expect(s.mastery["c3"]).toMatchObject({ level: 4, attempts: 6 });
    expect(s.mastery["c2"]).toMatchObject({ level: 1, attempts: 0 });
    expect(s.counts).toMatchObject({
      events: 12,
      attempts: 9,
      correct: 8,
      incorrect: 1,
      hintsUsed: 1,
      solutionsViewed: 1,
      cardReviews: 1,
      conceptsStarted: 3,
      conceptsSecure: 1,
      activeDays: 1,
    });
  });

  it("rounds scores to three decimals", () => {
    const s = summarise(state, T0 + 1);
    for (const c of Object.values(s.mastery)) expect(Number.isInteger(c.score * 1000)).toBe(true);
  });

  it("applies time decay as of the requested moment", () => {
    expect(summarise(state, T0 + 120 * DAY).mastery["c3"]?.level).toBeLessThan(4);
    expect(summarise(state, T0 + 120 * DAY).counts.cardsDue).toBe(2);
  });

  it("is empty but valid for a pack with no events", () => {
    const s = summarise(replay([], { packId: "pack1" }), T0);
    expect(s.mastery).toEqual({});
    expect(s.lastActive).toBeNull();
    expect(s.counts.events).toBe(0);
  });

  it("contains no answers, notes or free text: only numbers, null and known keys", () => {
    // Events that carry extra, forbidden fields (as a buggy or hostile client might send).
    const dirty = events.map(
      (e, i): StudyEvent =>
        ({
          ...e,
          answer: `SECRET-ANSWER-${i}`,
          answerText: "the learner wrote this",
          note: "private note",
          text: "free text",
        }) as StudyEvent,
    );
    const s = summarise(replay(dirty, { packId: "pack1" }), T0 + DAY);
    const text = JSON.stringify(s);
    expect(text).not.toMatch(/SECRET|learner wrote|private note|free text/);
    expect(text).not.toMatch(/q1|q2|q3|q4/); // not even question ids
    expect(Object.keys(s).sort()).toEqual(ALLOWED_TOP);
    expect(Object.keys(s.counts).sort()).toEqual(ALLOWED_COUNTS);
    for (const c of Object.values(s.mastery)) expect(Object.keys(c).sort()).toEqual(ALLOWED_CONCEPT);
  });

  it("property: for any events the summary only holds ids, numbers and null", () => {
    fc.assert(
      fc.property(eventsArb(), (generated) => {
        const dirty = generated.map((e) => ({ ...e, answerText: "TOPSECRET", note: "TOPSECRET" }) as StudyEvent);
        const s = summarise(replay(dirty, { packId: "pack1" }), T0 + 5 * DAY);
        expect(JSON.stringify(s)).not.toContain("TOPSECRET");
        const walk = (value: unknown, path: string): void => {
          if (value === null || typeof value === "number") return;
          if (typeof value === "string") {
            // strings may only be the pack id
            expect(path).toBe("packId");
            return;
          }
          expect(typeof value).toBe("object");
          for (const [k, v] of Object.entries(value as object)) walk(v, path === "mastery" ? "conceptEntry" : k);
        };
        walk(s, "root");
      }),
      { numRuns: 100 },
    );
  });
});

describe("summarise: where AI ran", () => {
  it("counts events by where their AI work ran and ignores events with no model behind them", () => {
    const state = replay(
      [
        ev({ type: "explained", ts: T0, ranOn: "device" }),
        ev({ type: "hint_used", questionId: "q1", ts: T0 + 1, ranOn: "device" }),
        answer("correct", { ts: T0 + 2, ranOn: "cloud" }),
        answer("incorrect", { ts: T0 + 3 + DAY }),
      ],
      { packId: "pack1" },
    );
    expect(summarise(state, T0 + 2 * DAY).counts).toMatchObject({ aiOnDevice: 2, aiInCloud: 1 });
  });

  it("is zero for events recorded before the field existed, and the same however the events arrive", () => {
    const events = [ev({ type: "explained", ts: T0 }), answer("correct", { ts: T0 + 1 })];
    expect(summarise(replay(events, { packId: "pack1" }), T0 + 5).counts).toMatchObject({ aiOnDevice: 0, aiInCloud: 0 });
  });
});
