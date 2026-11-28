import { PackSchema } from "@learning-os/schema";
import { describe, expect, it } from "vitest";
import sample from "./fixtures/sample-math-8.json";
import { buildToday, DEFAULT_MINUTES } from "./today";
import { event, stateFrom } from "./testing";

const pack = PackSchema.parse(sample);
const NOW = 1_700_000_000_000;
const DAY = 86_400_000;
const input = (events = [] as Parameters<typeof stateFrom>[0]) => ({ pack, state: stateFrom(events) });

describe("buildToday: where to start", () => {
  it("says 'start here' for a unit nothing has been done in, and 'keep going' once something has, matching the unit's meter", () => {
    const fresh = buildToday([input()], NOW);
    expect(fresh.packs[0]).toMatchObject({ started: false, level: 0 });
    for (const row of fresh.rows.filter((r) => r.kind === "learn")) expect(row.meta).toMatch(/start here/);
    const begun = buildToday([input([event({ type: "explained", conceptId: "variables-expressions", ts: NOW - DAY })])], NOW);
    expect(begun.packs[0]!.started).toBe(true);
    expect(begun.rows[0]!.meta).toMatch(/keep going/);
    expect(begun.rows[0]!.meta).not.toMatch(/start here/);
  });
});

describe("buildToday", () => {
  it("has no activity before anything is studied, so Today stays on its first-run layout", () => {
    const plan = buildToday([input()], NOW);
    expect(plan.activity).toBe(false);
    expect(plan.streak).toMatchObject({ current: 0, longest: 0, activeToday: false });
  });

  it("starts with the next new concept after the first activity, as a Learn session with a link to it", () => {
    const plan = buildToday([input([event({ type: "explained", conceptId: "variables-expressions", ts: NOW - DAY })])], NOW);
    expect(plan.activity).toBe(true);
    const [first] = plan.rows;
    expect(first).toMatchObject({ kind: "learn", to: "/study/sample-math-8/learn/variables-expressions" });
    expect(first!.title).toBe("Learn: Variables and expressions");
    // Started but not secure yet, so it is the concept to keep working on.
    expect(first!.concept).toEqual({ title: "Variables and expressions", weak: true });
    expect(first!.meta).toBe("Linear equations, 10 min, keep going");
  });

  it("puts cards due first, with a link to the cards, and counts them", () => {
    const missed = event({ type: "answered", conceptId: "one-step-equations", questionId: "q-one-add", outcome: "incorrect", ts: NOW - 3 * DAY });
    const plan = buildToday([input([missed, event({ type: "explained", conceptId: "variables-expressions", ts: NOW - 3 * DAY })])], NOW);
    expect(plan.rows[0]).toMatchObject({ kind: "cards", title: "Review 1 card", to: "/study/sample-math-8/cards" });
    expect(plan.rows[0]!.listenTo).toBeUndefined();
    expect(plan.dueCards).toBe(1);
  });

  it("shows a concept the learner is weak on as weak, with its questions, and links to practice for it", () => {
    const events = [
      event({ type: "explained", conceptId: "variables-expressions", ts: NOW - 4 * DAY }),
      event({ type: "answered", conceptId: "variables-expressions", questionId: "q-expr-evaluate", outcome: "correct", ts: NOW - 4 * DAY + 1000 }),
    ];
    const plan = buildToday([input(events)], NOW - 3 * DAY);
    const practise = plan.rows.find((r) => r.kind === "practise");
    expect(practise).toMatchObject({ to: "/study/sample-math-8/practice/variables-expressions" });
    expect(practise!.concept!.weak).toBe(true);
    expect(practise!.listenTo).toBe("/study/sample-math-8/listen?concept=variables-expressions");
    expect(practise!.meta).toMatch(/questions?, /);
  });

  it("fits the minutes, always keeps the top item, and says why each session is there", () => {
    const events = [event({ type: "explained", conceptId: "variables-expressions", ts: NOW - 2 * DAY }), event({ type: "answered", conceptId: "variables-expressions", questionId: "q-expr-evaluate", outcome: "incorrect", ts: NOW - 2 * DAY + 1000 })];
    const plan = buildToday([input(events)], NOW - DAY);
    expect(plan.totalMinutes).toBeLessThanOrEqual(DEFAULT_MINUTES + 10);
    expect(buildToday([input(events)], NOW - DAY, 1).rows).toHaveLength(1);
    expect(plan.reasons.length).toBeGreaterThan(0);
    for (const reason of plan.reasons) {
      expect(reason.text.length).toBeGreaterThan(10);
      expect(reason.unit).toBe("Linear equations");
    }
    expect(Number.isInteger(plan.totalMinutes)).toBe(true);
  });

  it("is empty, and says it was studied today, once the learner has done what is due", () => {
    // A card reviewed Easy just now is not due for days and no concept is waiting: nothing is left today.
    const events = [
      event({ type: "answered", conceptId: "variables-expressions", questionId: "q-expr-translate", outcome: "incorrect", ts: NOW - 5000 }),
      event({ type: "card_reviewed", conceptId: "variables-expressions", questionId: "q-expr-translate", rating: 4, ts: NOW - 1000 }),
    ];
    const plan = buildToday([input(events)], NOW);
    expect(plan.rows.every((r) => r.kind !== "cards")).toBe(true);
    expect(plan.studiedToday).toBe(true);
    expect(plan.streak.current).toBeGreaterThanOrEqual(1);
  });

  it("names the course and then the unit on each row, with commas", () => {
    const plan = buildToday([{ ...input([event({ type: "explained", conceptId: "variables-expressions", ts: NOW - DAY })]), courseTitle: "Algebra" }], NOW);
    expect(plan.rows[0]!.meta).toBe("Algebra, Linear equations, 10 min, keep going");
    for (const row of plan.rows) expect(row.meta).not.toMatch(/·/);
  });

  it("says whole minutes, even when half-minute cards make the sum a fraction", () => {
    const missed = ["q-one-add", "q-one-divide", "q-one-explain"].map((questionId, i) => event({ type: "answered", conceptId: "one-step-equations", questionId, outcome: "incorrect", ts: NOW - 3 * DAY + i }));
    const plan = buildToday([input([...missed, event({ type: "explained", conceptId: "variables-expressions", ts: NOW - 3 * DAY })])], NOW);
    expect(Number.isInteger(plan.totalMinutes)).toBe(true);
  });

  it("merges several packs, naming the pack on each row", () => {
    const other = { ...pack, id: "other-pack", title: "Other pack" };
    const plan = buildToday(
      [
        input([event({ type: "explained", conceptId: "variables-expressions", ts: NOW - DAY })]),
        { pack: other, state: stateFrom([event({ type: "explained", conceptId: "variables-expressions", ts: NOW - DAY, packId: "other-pack" })], "other-pack") },
      ],
      NOW,
    );
    expect(plan.packs.map((p) => p.title)).toEqual(["Linear equations", "Other pack"]);
    expect(plan.rows.length).toBeGreaterThan(0);
    for (const row of plan.rows) expect(row.meta).toMatch(/^(Linear equations|Other pack), /);
  });

  it("reports how many concepts are secure in each pack", () => {
    const plan = buildToday([input([event({ type: "explained", conceptId: "variables-expressions", ts: NOW - DAY })])], NOW);
    expect(plan.packs[0]).toMatchObject({ secure: 0, total: 5, base: "/study/sample-math-8" });
  });
});
