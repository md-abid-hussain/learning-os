import { describe, expect, it } from "vitest";
import type { Pack, StudyEvent } from "@learning-os/schema";
import { blockedConcepts, dueWithin, masteryByConcept, recentActivity, planInputs, readyNewConcepts, weakConcepts, fadingText, weakText } from "./plan";
import { replay } from "./state";
import { DAY, MIN, T0, answer, ev, makePack } from "./test-utils";

const pack = makePack();
const state = (events: StudyEvent[]) => replay(events, { packId: "pack1" });

/** n correct answers on a concept, one second apart, starting at `at`. */
function correct(conceptId: string, n: number, at = T0, questionId = "q1"): StudyEvent[] {
  return Array.from({ length: n }, (_, i) => answer("correct", { conceptId, questionId, ts: at + i * 1000 }));
}

const NOW = T0 + HOURS(1);
function HOURS(n: number) {
  return n * 60 * MIN;
}

describe("masteryByConcept", () => {
  it("lists every concept in pack order, including those never studied", () => {
    const views = masteryByConcept(state(correct("c1", 1)), pack, NOW);
    expect(views.map((v) => [v.conceptId, v.level])).toEqual([
      ["c1", 2],
      ["c2", 0],
      ["c3", 0],
      ["c4", 0],
    ]);
  });
});

describe("weakConcepts", () => {
  it("lists started concepts below Secure and leaves out unstarted and secure ones", () => {
    const s = state([...correct("c1", 4), answer("incorrect", { conceptId: "c4", questionId: "q9" })]);
    const weak = weakConcepts(s, pack, NOW);
    expect(weak.map((w) => w.conceptId)).toEqual(["c4"]);
    expect(weak[0]).toMatchObject({ level: 1, blockedBy: [], depth: 0 });
    expect(weak[0]?.weakness).toBeCloseTo(1 - weak[0]!.score, 10);
  });

  it("puts a concept after the prerequisite it is waiting for", () => {
    // c2 is weaker than c1, but c1 is Introduced only, so c2 must wait for it
    const s = state([
      answer("incorrect", { conceptId: "c1", questionId: "q1" }),
      answer("incorrect", { conceptId: "c2", questionId: "q3" }),
      answer("correct", { conceptId: "c4", questionId: "q9" }),
    ]);
    const weak = weakConcepts(s, pack, NOW);
    expect(weak.map((w) => w.conceptId)).toEqual(["c1", "c4", "c2"]);
    expect(weak.find((w) => w.conceptId === "c2")).toMatchObject({ blockedBy: ["c1"], depth: 1 });
  });

  it("measures depth along a chain of unmet prerequisites", () => {
    const s = state([
      answer("incorrect", { conceptId: "c1", questionId: "q1" }),
      answer("incorrect", { conceptId: "c2", questionId: "q3" }),
      answer("incorrect", { conceptId: "c3", questionId: "q4" }),
    ]);
    const weak = weakConcepts(s, pack, NOW);
    expect(weak.map((w) => [w.conceptId, w.depth])).toEqual([
      ["c1", 0],
      ["c2", 1],
      ["c3", 2],
    ]);
  });

  it("lets a concept through once its prerequisite is Practising", () => {
    const s = state([...correct("c1", 1), answer("incorrect", { conceptId: "c2", questionId: "q3" })]);
    const weak = weakConcepts(s, pack, NOW);
    expect(weak.find((w) => w.conceptId === "c2")?.blockedBy).toEqual([]);
  });

  it("orders equally blocked concepts by weakness, then id", () => {
    const s = state([
      answer("partial", { conceptId: "c4", questionId: "q9" }),
      answer("incorrect", { conceptId: "c1", questionId: "q1" }),
    ]);
    expect(weakConcepts(s, pack, NOW).map((w) => w.conceptId)).toEqual(["c1", "c4"]);
    const tie = state([
      answer("incorrect", { conceptId: "c4", questionId: "q9" }),
      answer("incorrect", { conceptId: "c1", questionId: "q1" }),
    ]);
    expect(weakConcepts(tie, pack, NOW).map((w) => w.conceptId)).toEqual(["c1", "c4"]);
  });

  it("a secure concept that has not been practised for weeks becomes weak", () => {
    const s = state(correct("c1", 6));
    expect(weakConcepts(s, pack, NOW)).toEqual([]);
    const later = weakConcepts(s, pack, T0 + 60 * DAY);
    expect(later.map((w) => w.conceptId)).toEqual(["c1"]);
    expect(later[0]?.retention).toBeLessThan(0.3);
  });

  it("does not loop on a prerequisite cycle", () => {
    const cyclic: Pack = {
      ...pack,
      concepts: pack.concepts.map((c) =>
        c.id === "c1" ? { ...c, prerequisites: ["c3"] } : c,
      ),
    };
    const s = state([
      answer("incorrect", { conceptId: "c1", questionId: "q1" }),
      answer("incorrect", { conceptId: "c2", questionId: "q3" }),
      answer("incorrect", { conceptId: "c3", questionId: "q4" }),
    ]);
    expect(weakConcepts(s, cyclic, NOW)).toHaveLength(3);
  });
});

describe("readyNewConcepts and blockedConcepts", () => {
  it("a new concept is ready when everything it builds on is at least Practising", () => {
    expect(readyNewConcepts(state([]), pack, NOW)).toEqual(["c1", "c4"]);
    expect(readyNewConcepts(state(correct("c1", 1)), pack, NOW)).toEqual(["c2", "c4"]);
    expect(readyNewConcepts(state([answer("incorrect", { conceptId: "c1" })]), pack, NOW)).toEqual(["c4"]);
  });

  it("lists every concept still waiting, started or not", () => {
    expect(blockedConcepts(state([]), pack, NOW)).toEqual([
      { conceptId: "c2", blockedBy: ["c1"] },
      { conceptId: "c3", blockedBy: ["c2"] },
    ]);
  });
});

describe("planInputs", () => {
  it("suggests the first new concepts to a learner with no history", () => {
    const plan = planInputs(state([]), pack, NOW, 30);
    expect(plan.items.map((i) => [i.kind, i.conceptIds[0]])).toEqual([
      ["learn", "c1"],
      ["learn", "c4"],
    ]);
    expect(plan.items[0]?.reason.code).toBe("next_new_concept");
    expect(plan.items[0]?.reason.params["unlocks"]).toEqual(["c2"]);
    expect(plan.totalMinutes).toBe(20);
    expect(plan.dueCardCount).toBe(0);
    expect(plan.deferred).toEqual([]);
  });

  it("ranks due cards above weak concepts, weak concepts above fading ones, fading above new", () => {
    const s = state([
      // weak: c1 introduced; q1 missed so a card exists and is due
      answer("incorrect", { conceptId: "c1", questionId: "q1", ts: T0 }),
      // fading: c4 was secure nine days ago
      ...correct("c4", 6, T0 - 9 * DAY, "q9"),
    ]);
    const plan = planInputs(s, pack, T0 + 2 * MIN, 120);
    expect(plan.items.map((i) => i.reason.code)).toEqual(["cards_due", "weak_concept", "fading"]);
    expect(plan.items.map((i) => i.kind)).toEqual(["cards", "learn", "review"]);
    expect(plan.dueCardCount).toBe(1);
    expect(plan.items[0]?.reason.params).toMatchObject({ count: 1 });
    expect(plan.items[0]?.questionIds).toEqual(["q1"]);
    expect(plan.items[2]?.reason.params["daysSince"]).toBe(9);
    // c2 builds on c1, which is only Introduced, so it does not appear as a new concept
    expect(plan.blocked.map((b) => b.conceptId)).toEqual(["c2", "c3"]);
  });

  it("picks learn, practise or review from the concept's level (the shared mastery-to-action rule)", () => {
    const s = state([...correct("c1", 1)]);
    const plan = planInputs(s, pack, NOW, 60);
    const c1 = plan.items.find((i) => i.conceptIds[0] === "c1");
    expect(c1).toMatchObject({ kind: "practise", minutes: 8 });
    expect(c1?.reason.params["level"]).toBe(2);
    expect(c1?.reason.text).toMatch(/getting there with .*, but it isn't secure yet\./);
  });

  it("fills the available time, defers what does not fit and keeps ranking order", () => {
    const s = state([
      answer("incorrect", { conceptId: "c1", questionId: "q1" }),
      answer("incorrect", { conceptId: "c4", questionId: "q9" }),
    ]);
    const plan = planInputs(s, pack, T0 + MIN, 13);
    expect(plan.totalMinutes).toBeLessThanOrEqual(13);
    expect(plan.items.map((i) => i.kind)).toEqual(["cards", "learn"]);
    expect(plan.deferred.map((i) => i.conceptIds[0])).toEqual(["c4"]);
  });

  it("splits a long card queue: the placed part has its own count, and only the remainder is deferred", () => {
    const events = Array.from({ length: 30 }, (_, i) =>
      answer("incorrect", { conceptId: "c1", questionId: `qx${i}`, ts: T0 + i }),
    );
    const plan = planInputs(state(events), pack, T0 + MIN, 6);
    const placed = plan.items[0]!;
    expect(placed).toMatchObject({ kind: "cards", minutes: 6 });
    expect(placed.questionIds).toHaveLength(12);
    expect(placed.reason.params["count"]).toBe(12);
    expect(placed.reason.text).toMatch(/^12 flashcards are due/);
    const rest = plan.deferred.find((i) => i.kind === "cards")!;
    expect(rest.reason.params["count"]).toBe(18);
    expect(rest.minutes).toBe(9);
    expect(rest.questionIds).toHaveLength(18);
    expect(rest.questionIds.some((id) => placed.questionIds.includes(id))).toBe(false);
    expect(plan.dueCardCount).toBe(30);
  });

  it("with more due cards than ids listed, never places more cards than it has ids for", () => {
    const events = Array.from({ length: 120 }, (_, i) =>
      answer("incorrect", { conceptId: "c1", questionId: `qy${String(i).padStart(3, "0")}`, ts: T0 + i }),
    );
    // 120 cards are 60 minutes; with 45 minutes the queue is trimmed, but only 50 ids are listed
    const plan = planInputs(state(events), pack, T0 + MIN, 45);
    const placed = plan.items[0]!;
    expect(placed.questionIds).toHaveLength(50);
    expect(placed.reason.params["count"]).toBe(50);
    expect(placed.minutes).toBe(25);
    expect(placed.reason.text).toMatch(/^50 flashcards/);
    const rest = plan.deferred.find((i) => i.kind === "cards")!;
    expect(rest.reason.params["count"]).toBe(70);
    expect(rest.minutes).toBe(35);
    expect(plan.totalMinutes).toBeLessThanOrEqual(45);
    // an untrimmed long queue keeps its full count with 50 ids listed
    const full = planInputs(state(events), pack, T0 + MIN, 90).items[0]!;
    expect(full.reason.params["count"]).toBe(120);
    expect(full.questionIds).toHaveLength(50);
    expect(plan.deferred.filter((i) => i.kind === "cards")).toHaveLength(1);
  });

  it("measures how long a concept has faded from the last graded attempt, not from reading", () => {
    const s = state([
      ...correct("c4", 6, T0 - 9 * DAY, "q9"),
      ev({ type: "explained", conceptId: "c4", ts: T0 - 1 * DAY }),
    ]);
    const item = planInputs(s, pack, T0 + MIN, 60).items.find((i) => i.reason.code === "fading");
    expect(item?.reason.params["daysSince"]).toBe(9);
    expect(item?.reason.text).toMatch(/9 days/);
  });

  it("includes the top item even when it is longer than the time available", () => {
    const plan = planInputs(state([]), pack, NOW, 3);
    expect(plan.items).toHaveLength(1);
    expect(plan.items[0]?.minutes).toBe(10);
    expect(plan.deferred).toHaveLength(1);
  });

  it("gives at least one card when only a little time is left", () => {
    const s = state([answer("incorrect", { conceptId: "c1", questionId: "q1" })]);
    const plan = planInputs(s, pack, T0 + MIN, 0);
    expect(plan.items[0]?.kind).toBe("cards");
    expect(plan.items[0]?.questionIds).toHaveLength(1);
  });

  it("skips a card item when no time is left and cards are not first", () => {
    const s = state([
      answer("incorrect", { conceptId: "c1", questionId: "q1" }),
      ...correct("c4", 1, T0, "q9"),
    ]);
    // 6 minutes: due card (0.5) fits, the 8-minute practice does not
    const plan = planInputs(s, pack, T0 + MIN, 6);
    expect(plan.items.map((i) => i.kind)).toEqual(["cards"]);
    expect(plan.deferred.map((i) => i.kind)).toContain("practise");
  });

  it("does not suggest a concept whose prerequisite is not yet Practising", () => {
    const s = state([
      answer("incorrect", { conceptId: "c1", questionId: "q1" }),
      answer("incorrect", { conceptId: "c2", questionId: "q3" }),
    ]);
    const plan = planInputs(s, pack, T0 + MIN, 120);
    expect(plan.items.some((i) => i.conceptIds[0] === "c2")).toBe(false);
    const c1 = plan.items.find((i) => i.reason.code === "weak_concept" && i.conceptIds[0] === "c1");
    expect(c1?.reason.params["unlocks"]).toEqual(["c2"]);
  });

  it("chooses practice questions that were never tried, then missed ones, then the stalest", () => {
    const s = state([
      answer("correct", { conceptId: "c1", questionId: "q1", ts: T0 }),
      answer("incorrect", { conceptId: "c1", questionId: "q2", ts: T0 + 1 }),
    ]);
    const plan = planInputs(s, pack, T0 + 2 * MIN, 60);
    const item = plan.items.find((i) => i.kind !== "cards" && i.conceptIds[0] === "c1");
    expect(item?.questionIds).toEqual(["q2", "q1"]);
    const fresh = planInputs(state([ev({ type: "explained", conceptId: "c1" })]), pack, NOW, 60);
    expect(fresh.items.find((i) => i.conceptIds[0] === "c1")?.questionIds).toEqual(["q1", "q2"]);
  });

  it("reports the streak and the due card count", () => {
    const s = state(correct("c1", 2));
    const plan = planInputs(s, pack, NOW, 30);
    expect(plan.streak).toEqual({ current: 1, longest: 1, activeToday: true });
    expect(plan.asOf).toBe(NOW);
    expect(plan.minutesAvailable).toBe(30);
  });

  it("is pure: calling it twice with the same inputs gives the same plan", () => {
    const s = state([answer("incorrect", { conceptId: "c1", questionId: "q1" })]);
    expect(planInputs(s, pack, NOW, 30)).toEqual(planInputs(s, pack, NOW, 30));
  });

  it("returns an empty plan when everything is secure and nothing is due", () => {
    const events = pack.concepts.flatMap((c) => correct(c.id, 6, T0, `q-${c.id}`));
    const plan = planInputs(state(events), pack, T0 + MIN, 30);
    expect(plan.items).toEqual([]);
    expect(plan.totalMinutes).toBe(0);
  });

  it("uses a card's overdue days in its priority, capped", () => {
    const s = state([answer("incorrect", { conceptId: "c1", questionId: "q1", ts: T0 })]);
    const fresh = planInputs(s, pack, T0 + MIN, 30).items[0]!;
    const stale = planInputs(s, pack, T0 + 50 * DAY, 30).items[0]!;
    expect(stale.priority).toBeGreaterThan(fresh.priority);
    expect(stale.priority).toBe(110);
    expect(stale.reason.text).toMatch(/1 flashcard is due/);
  });

  it("words several due cards in the plural", () => {
    const s = state([
      answer("incorrect", { conceptId: "c1", questionId: "q1" }),
      answer("incorrect", { conceptId: "c1", questionId: "q2" }),
    ]);
    expect(planInputs(s, pack, T0 + MIN, 30).items[0]?.reason.text).toMatch(/2 flashcards are due/);
  });
});

describe("recentActivity", () => {
  it("lists each of the last days, today first, with zeros for quiet days", () => {
    const events = [answer("correct", { ts: NOW - 1000, id: "a1" }), answer("incorrect", { ts: NOW - 2 * DAY, id: "a2" })];
    const result = recentActivity(replay(events, { packId: "pack1" }), NOW, 7);
    expect(result.days).toHaveLength(7);
    expect(result.days.map((d) => d.answered)).toEqual([1, 0, 1, 0, 0, 0, 0]);
    expect(result.answered).toBe(2);
    expect(result.correct).toBe(1);
  });

  it("ignores days outside the window and sums several packs", () => {
    const a = replay([answer("correct", { ts: NOW - 10 * DAY, id: "old" }), answer("correct", { ts: NOW, id: "n1" })], { packId: "pack1" });
    const b = replay([answer("correct", { ts: NOW, id: "n2", packId: "pack2" })], { packId: "pack2" });
    const result = recentActivity([a, b], NOW, 7);
    expect(result.answered).toBe(2);
    expect(result.days[0]!.answered).toBe(2);
  });

  it("is all zeros with no activity", () => {
    const result = recentActivity(replay([], { packId: "pack1" }), NOW, 3);
    expect(result.days).toHaveLength(3);
    expect(result.answered).toBe(0);
  });
});

describe("dueWithin", () => {
  it("counts cards due after the start and up to the end only", () => {
    const state = replay([ev({ type: "solution_viewed", questionId: "q1", conceptId: "c1", ts: NOW })], { packId: "pack1" });
    const due = Object.values(state.cards)[0]!.due;
    expect(dueWithin(state, due - 1, due)).toBe(1);
    expect(dueWithin(state, due, due + DAY)).toBe(0);
    expect(dueWithin(state, due - DAY, due - 1)).toBe(0);
  });
});

describe("the plan's reasons read as plain sentences", () => {
  it("never show a level out of four or a percentage, and name the concept", () => {
    expect(weakText("Slope", 1)).toBe("You've only just started Slope, so it needs more work.");
    expect(weakText("Slope", 2)).toBe("You're getting there with Slope, but it isn't secure yet.");
    expect(fadingText("Slope", 9)).toBe("You haven't practised Slope for 9 days, so it is starting to fade.");
    expect(fadingText("Slope", 1)).toBe("You haven't practised Slope for 1 day, so it is starting to fade.");
    expect(fadingText("Slope", 0)).toBe("Slope is starting to fade: it has not been practised recently.");
    for (const text of [weakText("Slope", 1), weakText("Slope", 2), fadingText("Slope", 3)]) expect(text).not.toMatch(/\d+ of 4|%/);
  });

  it("come from the pack's concept titles, for every kind of item in a plan", () => {
    const s = state([...correct("c1", 1)]);
    const texts = planInputs(s, pack, NOW, 120).items.map((i) => i.reason.text);
    expect(texts.length).toBeGreaterThan(0);
    const titles = pack.concepts.map((c) => c.title);
    for (const text of texts) {
      if (/flashcards? (is|are) due/.test(text)) continue;
      expect(titles.some((t) => text.includes(t))).toBe(true);
      expect(text).not.toMatch(/\d+ of 4|\(\d+%\)|Mastery is only/);
    }
  });
});
