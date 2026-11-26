import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ACTIVE_WINDOW_MS, computeInsights, insightsCsv, type LearnerSummary } from "./insights";

const NOW = 1_700_000_000_000;
const concepts = [
  { id: "a", title: "One-step" },
  { id: "b", title: "Two-step" },
];
const learner = (uid: string) => ({ uid, name: uid.toUpperCase() });
const summary = (uid: string, levels: Record<string, number>, over: Partial<LearnerSummary> = {}): LearnerSummary => ({
  uid,
  asOf: NOW,
  lastActive: NOW - 1000,
  mastery: Object.fromEntries(Object.entries(levels).map(([id, level]) => [id, { level, attempts: level > 0 ? 3 : 0 }])),
  counts: { attempts: 5, correct: 3, conceptsStarted: Object.values(levels).filter((l) => l > 0).length, conceptsSecure: 0, activeDays: 2, aiOnDevice: 0, aiInCloud: 0 },
  ...over,
});

describe("computeInsights", () => {
  it("counts who has started and who was active this week, and lists who was not", () => {
    const result = computeInsights({
      concepts,
      learners: ["l1", "l2", "l3", "l4"].map(learner),
      summaries: [summary("l1", { a: 3 }), summary("l2", { a: 1 }, { lastActive: NOW - ACTIVE_WINDOW_MS - 1 })],
      now: NOW,
    });
    expect(result).toMatchObject({ learners: 4, started: 2, activeThisWeek: 1 });
    expect(result.inactive.map((i) => i.uid)).toEqual(["l2", "l3", "l4"]);
    expect(result.inactive.find((i) => i.uid === "l3")?.lastActive).toBeNull();
  });

  it("flags a concept as weak when half or more of the learners who opened the pack are below Practising, leaving out those who have not", () => {
    const result = computeInsights({
      concepts,
      learners: ["l1", "l2", "l3", "l4"].map(learner),
      summaries: [summary("l1", { a: 3, b: 1 }), summary("l2", { a: 2, b: 1 })],
      now: NOW,
    });
    // Only l1 and l2 opened it. a: 3 and 2 are fine -> 0 of 2, not weak. b: both at 1 -> 2 of 2, weak. l3 and l4 are neither.
    expect(result.concepts.map((c) => [c.id, c.belowCount, c.weak])).toEqual([["a", 0, false], ["b", 2, true]]);
    expect(result.notStarted).toBe(2);
    const strong = computeInsights({ concepts, learners: ["l1", "l2"].map(learner), summaries: [summary("l1", { a: 3, b: 3 }), summary("l2", { a: 2, b: 1 })], now: NOW });
    expect(strong.concepts.map((c) => [c.id, c.weak])).toEqual([["a", false], ["b", true]]);
  });

  it("shows not-opened learners as null cells, never as zero, and keeps the mean to those who opened it", () => {
    const result = computeInsights({ concepts, learners: ["l1", "l2"].map(learner), summaries: [summary("l1", { a: 4, b: 2 })], now: NOW });
    expect(result.rows[1]!.cells).toEqual([null, null]);
    expect(result.averageLevel).toBe(3);
    expect(computeInsights({ concepts, learners: [learner("l9")], summaries: [], now: NOW }).averageLevel).toBeNull();
  });

  it("has no weak concepts and no division by zero for an empty batch", () => {
    const result = computeInsights({ concepts, learners: [], summaries: [], now: NOW });
    expect(result.concepts.every((c) => !c.weak)).toBe(true);
    expect(result.learners).toBe(0);
  });

  it("calls nothing weak when nobody has practised, whether there are no learners or learners who joined but never did", () => {
    const joined = computeInsights({ concepts, learners: ["l1", "l2", "l3"].map(learner), summaries: [], now: NOW });
    expect(joined).toMatchObject({ learners: 3, started: 0, activeThisWeek: 0, averageLevel: null });
    expect(joined.concepts.map((c) => [c.belowCount, c.weak])).toEqual([[0, false], [0, false]]);
    expect(joined.notStarted).toBe(3);
    const empty = computeInsights({ concepts, learners: [], summaries: [], now: NOW });
    expect(empty.concepts.map((c) => c.weak)).toEqual([false, false]);
    // A summary with no attempts and no mastery counts as not opened too.
    const blank = computeInsights({ concepts, learners: [learner("l1")], summaries: [summary("l1", {}, { lastActive: null, counts: { attempts: 0, correct: 0, conceptsStarted: 0, conceptsSecure: 0, activeDays: 0, aiOnDevice: 0, aiInCloud: 0 } })], now: NOW });
    expect(blank.started).toBe(0);
    expect(blank.concepts.every((c) => !c.weak)).toBe(true);
  });

  it("does not let learners who have not started push a concept to weak, and reports them as their own figure", () => {
    // Ten learners, two started and doing well: eight not started must not make anything weak.
    const learners = Array.from({ length: 10 }, (_, i) => learner(`m${i}`));
    const mixed = computeInsights({ concepts, learners, summaries: [summary("m0", { a: 3, b: 2 }), summary("m1", { a: 4, b: 3 })], now: NOW });
    expect(mixed).toMatchObject({ learners: 10, started: 2, notStarted: 8 });
    expect(mixed.concepts.map((c) => [c.belowCount, c.weak])).toEqual([[0, false], [0, false]]);
    // Of three who started, two struggle on b: weak, however many have not started.
    const struggling = computeInsights({ concepts, learners, summaries: [summary("m0", { a: 3, b: 1 }), summary("m1", { a: 3, b: 0 }), summary("m2", { a: 3, b: 3 })], now: NOW });
    expect(struggling.concepts.map((c) => [c.belowCount, c.weak])).toEqual([[0, false], [2, true]]);
    expect(struggling.notStarted).toBe(7);
  });

  it("ignores summaries of people who are not in the batch", () => {
    const result = computeInsights({ concepts, learners: [learner("l1")], summaries: [summary("stranger", { a: 4 })], now: NOW });
    expect(result.started).toBe(0);
  });

  it("holds the invariants for any batch: weak means half or more below, started never exceeds learners", () => {
    const level = fc.integer({ min: 0, max: 4 });
    fc.assert(
      fc.property(fc.array(fc.record({ opened: fc.boolean(), a: level, b: level, age: fc.integer({ min: 0, max: 20 * 86_400_000 }) }), { maxLength: 30 }), (people) => {
        const learners = people.map((_, i) => learner(`u${i}`));
        const summaries = people.flatMap((p, i) => (p.opened ? [summary(`u${i}`, { a: p.a, b: p.b }, { lastActive: NOW - p.age })] : []));
        const r = computeInsights({ concepts, learners, summaries, now: NOW });
        expect(r.started).toBeLessThanOrEqual(r.learners);
        expect(r.activeThisWeek + r.inactive.length).toBe(r.learners);
        for (const c of r.concepts) {
          expect(c.weak).toBe(r.started > 0 && c.belowCount * 2 >= r.started);
          expect(c.belowCount).toBeLessThanOrEqual(r.started);
        }
        expect(r.notStarted).toBe(r.learners - r.started);
      }),
    );
  });
});

describe("insightsCsv", () => {
  it("exports learner, concept and level, and cannot be turned into a formula by a name", () => {
    const r = computeInsights({ concepts, learners: [{ uid: "x", name: '=HYPERLINK("evil")' }, learner("l2")], summaries: [summary("l2", { a: 2 })], now: NOW });
    const csv = insightsCsv(r).split("\n");
    expect(csv[0]).toBe("learner,concept,level");
    expect(csv[1]).toBe(`"'=HYPERLINK(""evil"")","One-step",not opened`);
    expect(csv).toContain('"L2","One-step",2');
  });
});

describe("computeInsights: where AI ran", () => {
  const withAi = (uid: string, aiOnDevice: number, aiInCloud: number) =>
    summary(uid, { a: 1 }, { counts: { attempts: 5, correct: 3, conceptsStarted: 1, conceptsSecure: 0, activeDays: 1, aiOnDevice, aiInCloud } });

  it("adds up the batch's on-device and cloud steps and gives the share", () => {
    const r = computeInsights({ concepts, learners: ["l1", "l2", "l3"].map(learner), summaries: [withAi("l1", 6, 2), withAi("l2", 2, 0)], now: NOW });
    expect(r.ai).toEqual({ onDevice: 8, inCloud: 2, share: 0.8 });
  });

  it("has no share before any AI-assisted step (older summaries have none)", () => {
    const r = computeInsights({ concepts, learners: [learner("l1")], summaries: [summary("l1", { a: 1 })], now: NOW });
    expect(r.ai).toEqual({ onDevice: 0, inCloud: 0, share: null });
  });
});
