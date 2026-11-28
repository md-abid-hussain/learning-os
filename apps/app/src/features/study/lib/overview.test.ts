import { PackSchema } from "@learning-os/schema";
import { describe, expect, it } from "vitest";
import sample from "./fixtures/sample-math-8.json";
import { actionForLevel, conceptRows, continueTarget, dueCount, packLevel, secureCount, studyCounts } from "./overview";
import { event, stateFrom } from "./testing";

const pack = PackSchema.parse(sample);
const NOW = 1_700_000_000_000;
const DAY = 86_400_000;
const at = (minutesAgo: number) => NOW - minutesAgo * 60_000;

/** Answer a question correctly `times` times, so the concept reaches Secure. */
function secure(conceptId: string, questionIds: string[], start: number) {
  return Array.from({ length: 4 }, (_, i) =>
    event({ type: "answered", conceptId, questionId: questionIds[i % questionIds.length], outcome: "correct", ts: start + i * 1000 }),
  );
}

describe("conceptRows", () => {
  it("starts every concept at Not started with Learn, and holds later concepts behind their prerequisites", () => {
    const rows = conceptRows(pack, stateFrom([]), NOW);
    expect(rows.map((r) => r.mastery.level)).toEqual([0, 0, 0, 0, 0]);
    expect(rows.every((r) => r.action === "learn")).toBe(true);
    expect(rows[0]!.blockedBy).toEqual([]);
    expect(rows[2]!.blockedBy).toEqual(["one-step-equations"]);
  });

  it("follows the action rule from the screen spec: levels 0 and 1 Learn, 2 Practise, 3 and 4 Review", () => {
    expect([0, 1, 2, 3, 4].map((l) => actionForLevel(l as 0))).toEqual(["learn", "learn", "practise", "review", "review"]);
  });

  it("reads mastery from study events", () => {
    const state = stateFrom([...secure("variables-expressions", ["q-expr-translate", "q-expr-evaluate"], at(60 * 24))]);
    const rows = conceptRows(pack, state, NOW);
    expect(rows[0]!.mastery.level).toBeGreaterThanOrEqual(3);
    expect(rows[0]!.action).toBe("review");
    expect(secureCount(rows)).toBe(1);
    expect(packLevel(rows)).toBe(0);
  });
});

describe("continueTarget", () => {
  it("starts a new pack at its first concept", () => {
    expect(continueTarget(pack, stateFrom([]), NOW)).toEqual({
      conceptId: "variables-expressions",
      action: "learn",
      fresh: true,
      partWayThroughLearn: false,
    });
  });

  it("returns to a concept that was read but not practised, and says the learner stopped part way through Learn", () => {
    const state = stateFrom([event({ type: "explained", conceptId: "variables-expressions", ts: at(5) })]);
    expect(continueTarget(pack, state, NOW)).toMatchObject({ conceptId: "variables-expressions", action: "learn", partWayThroughLearn: true });
  });

  it("moves on to the next concept once the earlier one is secure", () => {
    const state = stateFrom(secure("variables-expressions", ["q-expr-translate", "q-expr-evaluate"], at(10)));
    const target = continueTarget(pack, state, NOW);
    expect(target.conceptId).toBe("one-step-equations");
    expect(target.fresh).toBe(false);
  });

  it("goes to the concept being worked on before a new one", () => {
    const state = stateFrom([
      event({ type: "explained", conceptId: "variables-expressions", ts: at(40) }),
      event({ type: "answered", conceptId: "variables-expressions", questionId: "q-expr-evaluate", outcome: "correct", ts: at(30) }),
    ]);
    const target = continueTarget(pack, state, NOW);
    expect(target.conceptId).toBe("variables-expressions");
    expect(target.action).toBe("practise");
  });
});

describe("dueCount", () => {
  it("counts cards from missed questions that are due now", () => {
    const state = stateFrom([event({ type: "answered", conceptId: "one-step-equations", questionId: "q-one-add", outcome: "incorrect", ts: at(60 * 24 * 3) })]);
    expect(dueCount(state, NOW + DAY)).toBe(1);
    expect(dueCount(stateFrom([]), NOW)).toBe(0);
  });
});

describe("studyCounts", () => {
  it("is all zero before anything is studied, with the unit's totals", () => {
    expect(studyCounts(pack, stateFrom([]), NOW)).toEqual({ read: 0, concepts: 5, answered: 0, questions: pack.questions.length, due: 0, cards: 0 });
  });

  it("counts concepts read, distinct questions answered, and the cards made from them", () => {
    const events = [
      event({ type: "explained", conceptId: "variables-expressions", ts: at(60) }),
      event({ type: "answered", conceptId: "variables-expressions", questionId: "q-expr-evaluate", outcome: "incorrect", ts: at(59) }),
      event({ type: "answered", conceptId: "variables-expressions", questionId: "q-expr-evaluate", outcome: "correct", ts: at(58) }),
      event({ type: "answered", conceptId: "one-step-equations", questionId: "q-one-add", outcome: "correct", ts: at(57) }),
    ];
    const counts = studyCounts(pack, stateFrom(events), NOW);
    expect(counts).toMatchObject({ read: 2, answered: 2 });
    expect(counts.cards).toBeGreaterThanOrEqual(1);
  });
});
