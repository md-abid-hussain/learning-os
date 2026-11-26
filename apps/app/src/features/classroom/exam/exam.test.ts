import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Question } from "@learning-os/schema";
import { finishAttempt, isOver, lockAttempt, rememberReview, saveAnswer, setFlag, startAttempt, submitAttempt, syncAttempt, testQuestions } from "./attempt";
import { MemoryExamStore, newAttempt, type StoredTest } from "./local";
import { resultsReleased, scoreTest, submittedNote, validMark, weakestConcept } from "./scoring";
import { autoPlan, bank, clampPlan, estimateMinutes, marksOf, pickQuestions, planTotal } from "./select";
import { toSubmission } from "./tests";
import { buildQueue } from "./queue";
import { availability, clock, clockName, endsAt, remainingMs } from "./timing";

const rubric = { criteria: [{ id: "method", description: "Method", marks: 2 }, { id: "answer", description: "Answer", marks: 1 }] };
const mcq = (id: string, concept: string): Question => ({ id, conceptIds: [concept], type: "mcq", stem: "Pick", options: ["a", "b"], answer: "a", hintLadder: [] });
const numeric = (id: string, concept: string): Question => ({ id, conceptIds: [concept], type: "numeric", stem: "Number", answer: "5", hintLadder: [] });
const short = (id: string, concept: string): Question => ({ id, conceptIds: [concept], type: "short", stem: "Explain", answer: "ref", hintLadder: [], rubric });

const QUESTIONS: Question[] = [
  mcq("m1", "c1"), mcq("m2", "c1"), numeric("n1", "c1"), short("w1", "c1"),
  mcq("m3", "c2"), short("w2", "c2"), short("w3", "c2"),
];

describe("choosing questions", () => {
  it("counts the bank by concept and kind", () => {
    expect(bank(QUESTIONS).get("c1")).toEqual({ mcq: 2, numeric: 1, written: 1 });
    expect(bank(QUESTIONS).get("c2")).toEqual({ mcq: 1, numeric: 0, written: 2 });
  });

  it("picks the first questions of each kind, in the pack's order", () => {
    const picked = pickQuestions(QUESTIONS, { c1: { mcq: 1, written: 1 }, c2: { written: 2 } });
    expect(picked.map((q) => q.id)).toEqual(["m1", "w1", "w2", "w3"]);
  });

  it("never asks for more than the bank holds", () => {
    const plan = clampPlan(QUESTIONS, { c1: { mcq: 9, numeric: -2, written: 1.9 }, nope: { mcq: 3 } });
    expect(plan.c1).toEqual({ mcq: 2, numeric: 0, written: 1 });
    expect(plan.nope).toEqual({ mcq: 0, numeric: 0, written: 0 });
  });

  it("spreads a total across concepts so each is covered first", () => {
    const plan = autoPlan(QUESTIONS, 2);
    expect(planTotal(plan)).toBe(2);
    expect(planTotal({ c1: plan.c1! })).toBe(1);
    expect(planTotal({ c2: plan.c2! })).toBe(1);
  });

  it("stops at the size of the bank", () => {
    expect(planTotal(autoPlan(QUESTIONS, 100))).toBe(QUESTIONS.length);
  });

  it("property: an auto plan picks exactly min(total, bank) distinct questions", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 30 }), (total) => {
        const picked = pickQuestions(QUESTIONS, autoPlan(QUESTIONS, total));
        expect(picked).toHaveLength(Math.min(total, QUESTIONS.length));
        expect(new Set(picked.map((q) => q.id)).size).toBe(picked.length);
      }),
    );
  });

  it("values a written question at its rubric and the others at one mark", () => {
    expect(marksOf(short("w", "c1"))).toBe(3);
    expect(marksOf(mcq("m", "c1"))).toBe(1);
    expect(estimateMinutes(QUESTIONS)).toBe(3 * 1 + 2 + 3 * 4);
  });
});

describe("scoring", () => {
  const qs = [mcq("m1", "c1"), numeric("n1", "c1"), short("w1", "c2"), short("w2", "c2")];

  it("marks multiple-choice and numeric answers exactly and holds written ones for the teacher", () => {
    const score = scoreTest(qs, { m1: "a", n1: "6", w1: "because", w2: "" });
    expect(score.rows.map((r) => [r.questionId, r.state, r.earned])).toEqual([
      ["m1", "marked", 1],
      ["n1", "marked", 0],
      ["w1", "to-confirm", null],
      ["w2", "unanswered", 0],
    ]);
    expect(score.toConfirm).toEqual(["w1"]);
    expect(score.earned).toBe(1);
    expect(score.available).toBe(1 + 1 + 3 + 3);
  });

  it("counts a written answer only once the teacher confirmed it, capped at its marks", () => {
    const score = scoreTest(qs, { w1: "because" }, { w1: { mark: 9, max: 3, at: 1 } });
    expect(score.toConfirm).toEqual([]);
    expect(score.rows.find((r) => r.questionId === "w1")).toMatchObject({ state: "confirmed", earned: 3 });
  });

  it("never lets a stored provisional mark add to the score", () => {
    const score = scoreTest(qs, { w1: "because" }, {});
    expect(score.earned).toBe(0);
  });

  it("releases results only when the window closed, results are on and nothing waits", () => {
    const waiting = scoreTest(qs, { w1: "x" });
    const done = scoreTest(qs, { w1: "x" }, { w1: { mark: 1, max: 3, at: 1 } });
    const base = { now: 200, closesAt: 100, showResults: true };
    expect(resultsReleased(base, waiting)).toBe(false);
    expect(resultsReleased(base, done)).toBe(true);
    expect(resultsReleased({ ...base, now: 50 }, done)).toBe(false);
    expect(resultsReleased({ ...base, showResults: false }, done)).toBe(false);
  });

  it("tells a learner on a closed test that the teacher's check is pending, and promises nothing before it closes", () => {
    const waiting = scoreTest(qs, { w1: "x" });
    const base = { now: 200, closesAt: 100, showResults: true };
    expect(submittedNote(base, waiting, "Nov 28")).toMatch(/Marks pending your teacher's check/);
    expect(submittedNote({ ...base, now: 50 }, waiting, "Nov 28")).toMatch(/after the test closes on Nov 28/);
    expect(submittedNote({ ...base, showResults: false }, waiting, "Nov 28")).toBe("Your teacher will share results with you.");
  });

  it("names the concept with the lowest share of marks, or none when nothing was lost", () => {
    const score = scoreTest(qs, { m1: "a", n1: "5", w1: "x", w2: "y" }, { w1: { mark: 0, max: 3, at: 1 }, w2: { mark: 3, max: 3, at: 1 } });
    expect(weakestConcept(qs, score)).toBe("c2");
    const perfect = scoreTest(qs, { m1: "a", n1: "5", w1: "x", w2: "y" }, { w1: { mark: 3, max: 3, at: 1 }, w2: { mark: 3, max: 3, at: 1 } });
    expect(weakestConcept(qs, perfect)).toBeNull();
  });
  it("names no weakest concept when the test covers only one", () => {
    const one = qs.filter((q) => q.conceptIds[0] === "c2");
    const score = scoreTest(one, { w1: "x" }, { w1: { mark: 0, max: 3, at: 1 } });
    expect(weakestConcept(one, score)).toBeNull();
  });

  it("accepts only whole marks within the maximum", () => {
    expect(validMark(2, 3)).toBe(true);
    expect(validMark(4, 3)).toBe(false);
    expect(validMark(-1, 3)).toBe(false);
    expect(validMark(1.5, 3)).toBe(false);
  });

  it("property: the score is between 0 and the marks available, whatever the answers and reviews", () => {
    fc.assert(
      fc.property(fc.dictionary(fc.constantFrom("m1", "n1", "w1", "w2"), fc.string()), fc.dictionary(fc.constantFrom("w1", "w2"), fc.integer({ min: -5, max: 20 })), (answers, marks) => {
        const review = Object.fromEntries(Object.entries(marks).map(([k, mark]) => [k, { mark, max: 3, at: 1 }]));
        const score = scoreTest(qs, answers, review);
        expect(score.earned).toBeGreaterThanOrEqual(0);
        expect(score.earned).toBeLessThanOrEqual(score.available);
      }),
    );
  });
});

describe("timing", () => {
  const w = { opensAt: 1000, closesAt: 100_000, durationMinutes: 1 };

  it("opens and closes the window", () => {
    expect(availability(w, 999)).toBe("before");
    expect(availability(w, 1000)).toBe("open");
    expect(availability(w, 100_000)).toBe("closed");
  });

  it("ends after the duration, or at the close when that comes first", () => {
    expect(endsAt(w, 5000)).toBe(65_000);
    expect(endsAt(w, 90_000)).toBe(100_000);
    expect(remainingMs(w, 5000, 70_000)).toBe(0);
  });

  it("writes the clock and its spoken name", () => {
    expect(clock(18 * 60_000 + 42_000)).toBe("18:42");
    expect(clock(61 * 60_000)).toBe("1:01:00");
    expect(clockName(18 * 60_000 + 42_000)).toBe("18 minutes 42 seconds left");
    expect(clockName(61_000)).toBe("1 minute 1 second left");
  });
});

describe("an attempt", () => {
  const test = (over: Partial<StoredTest> = {}): StoredTest => ({
    key: "w~t", id: "t", workspaceId: "w", title: "Chapter 4", packId: "p", version: 1, batchIds: ["b1"], questionIds: ["m1", "w1"],
    opensAt: 1000, closesAt: 100_000, durationMinutes: 1, showResults: true, createdBy: "tessa", createdAt: 1, savedAt: 1, ...over,
  });

  it("starts inside the window only, and picks the same attempt up again with its first start time", async () => {
    const store = new MemoryExamStore();
    expect(await startAttempt(store, test(), "lena", 500)).toBeNull();
    const first = await startAttempt(store, test(), "lena", 2000);
    expect(first?.startedAt).toBe(2000);
    expect((await startAttempt(store, test(), "lena", 30_000))?.startedAt).toBe(2000);
  });

  it("saves answers and flags on the device, and refuses them after the end", async () => {
    const store = new MemoryExamStore();
    const t = test();
    let a = (await startAttempt(store, t, "lena", 2000))!;
    a = await saveAnswer(store, t, a, "m1", "a", 3000);
    a = await setFlag(store, t, a, "w1", true, 3500);
    expect((await store.getAttempt("w", "t", "lena"))?.answers).toEqual({ m1: "a" });
    expect((await store.getAttempt("w", "t", "lena"))?.flags).toEqual(["w1"]);
    a = await setFlag(store, t, a, "w1", false, 4000);
    expect(a.flags).toEqual([]);
    expect(isOver(a, t, 62_001)).toBe(true);
    const late = await saveAnswer(store, t, a, "m1", "b", 62_001);
    expect(late.answers.m1).toBe("a");
  });

  it("submits at the end time, not when a reopened tab noticed, and marks once", async () => {
    const store = new MemoryExamStore();
    const t = test();
    const a = await saveAnswer(store, t, (await startAttempt(store, t, "lena", 2000))!, "w1", "because", 3000);
    let marked = 0;
    const sent: unknown[] = [];
    const done = await submitAttempt(store, t, a, 90_000, {
      mark: async () => (marked++, { hadLocalModel: true, grades: { w1: { earned: 1, available: 3, confidence: 0.9, feedback: "ok", criteria: [], target: "device" } } }),
      send: async (input) => void sent.push(input),
    });
    expect(done.submittedAt).toBe(62_000);
    expect(done.synced).toBe(true);
    expect(sent).toHaveLength(1);
    // Submitting again changes nothing and sends nothing more.
    await submitAttempt(store, t, done, 95_000, { mark: async () => (marked++, { hadLocalModel: true, grades: {} }), send: async () => void sent.push(1) });
    expect(marked).toBe(1);
    expect(sent).toHaveLength(1);
  });

  it("keeps a submitted attempt queued on the device when the network fails, and sends it on the next try", async () => {
    const store = new MemoryExamStore();
    const t = test();
    const a = await saveAnswer(store, t, (await startAttempt(store, t, "lena", 2000))!, "m1", "a", 3000);
    const failed = await submitAttempt(store, t, a, 5000, { mark: async () => ({ hadLocalModel: false, grades: {} }), send: async () => Promise.reject(new Error("offline")) });
    expect(failed.synced).toBe(false);
    expect(failed.hadLocalModel).toBe(false);
    expect((await store.getAttempt("w", "t", "lena"))?.submittedAt).toBe(5000);
    const sent: unknown[] = [];
    const again = await syncAttempt(store, failed, async (i) => void sent.push(i), 6000);
    expect(again.synced).toBe(true);
    expect(sent).toHaveLength(1);
  });

  it("survives marking that throws: the answers are sent with no provisional marks", async () => {
    const store = new MemoryExamStore();
    const t = test();
    const a = await saveAnswer(store, t, (await startAttempt(store, t, "lena", 2000))!, "w1", "x", 3000);
    const sent: { deviceGrades: object }[] = [];
    const done = await submitAttempt(store, t, a, 5000, { mark: async () => Promise.reject(new Error("model stopped")), send: async (i) => void sent.push(i) });
    expect(done.synced).toBe(true);
    expect(sent[0]!.deviceGrades).toEqual({});
  });

  it("remembers the teacher's review so results show offline", async () => {
    const store = new MemoryExamStore();
    const a = { ...newAttempt("w", "t", "lena", 1), submittedAt: 5, hadLocalModel: false, synced: true };
    const next = await rememberReview(store, a, { uid: "lena", answers: {}, deviceGrades: {}, flags: [], startedAt: 1, deviceSubmittedAt: 5, submittedAt: 6, review: { w1: { mark: 2, max: 3, at: 7 } }, reviewedAt: 8 }, 9);
    expect(next.review).toEqual({ w1: { mark: 2, max: 3, at: 7 } });
    expect((await store.getAttempt("w", "t", "lena"))?.review).toEqual(next.review);
  });

  it("lists a test's questions in its own order and skips ones the pack no longer has", () => {
    expect(testQuestions(QUESTIONS, ["w1", "gone", "m1"]).map((q) => q.id)).toEqual(["w1", "m1"]);
  });

  it("locks the answers first: a stale screen cannot edit or un-submit a locked attempt", async () => {
    const store = new MemoryExamStore();
    const t = test();
    const stale = await saveAnswer(store, t, (await startAttempt(store, t, "lena", 2000))!, "m1", "a", 3000);
    const locked = await lockAttempt(store, t, stale, 5000);
    expect(locked.submittedAt).toBe(5000);
    const after = await saveAnswer(store, t, stale, "m1", "b", 5500);
    expect(after.submittedAt).toBe(5000);
    expect((await store.getAttempt("w", "t", "lena"))).toMatchObject({ submittedAt: 5000, answers: { m1: "a" } });
    expect((await setFlag(store, t, stale, "w1", true, 5600)).flags).toEqual([]);
  });

  it("finishes an attempt that was locked but never marked (the tab closed mid-marking)", async () => {
    const store = new MemoryExamStore();
    const t = test();
    const locked = await lockAttempt(store, t, (await startAttempt(store, t, "lena", 2000))!, 5000);
    expect(locked.hadLocalModel).toBeNull();
    const sent: unknown[] = [];
    const done = await finishAttempt(store, locked, 9000, { mark: async () => ({ hadLocalModel: false, grades: {} }), send: async (i) => void sent.push(i) });
    expect(done).toMatchObject({ synced: true, hadLocalModel: false });
    expect(sent).toHaveLength(1);
  });

  it("reads a submission with non-string answers without breaking the review queue", () => {
    const doc = { get: (f: string) => ({ answers: { w1: 5, w2: { x: 1 }, w3: "ok" }, deviceGrades: { w3: "nope", w1: { earned: 1, available: 3 } }, review: { w1: 7 }, flags: ["w1", 3] })[f] };
    const row = toSubmission("lena", doc);
    expect(row.answers).toEqual({ w1: "", w2: "", w3: "ok" });
    expect(row.deviceGrades).toEqual({ w1: { earned: 1, available: 3 } });
    expect(row.review).toEqual({});
    expect(row.flags).toEqual(["w1"]);
    expect(() => buildQueue([short("w1", "c"), short("w3", "c")], [row])).not.toThrow();
    expect(buildQueue([short("w1", "c"), short("w3", "c")], [row]).map((i) => i.question.id)).toEqual(["w3"]);
  });
});
