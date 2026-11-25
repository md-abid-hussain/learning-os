import { describe, expect, it } from "vitest";
import { cardEventsOf, loadStudyState, recordStudyEvent, voidEvents } from "./learner";
import { memoryStudyDeps } from "./testing";

const KEY = "k";

describe("removing a card", () => {
  it("takes back the miss and the reviews that made it, keeps right answers, and the card stays gone", async () => {
    const deps = memoryStudyDeps();
    let state = await loadStudyState(KEY, deps);
    const rec = async (input: Parameters<typeof recordStudyEvent>[0]) => {
      deps.now += 60_000;
      const r = await recordStudyEvent(input, state, { deps });
      state = r.state;
      return r.event;
    };
    await rec({ packId: KEY, conceptId: "c1", questionId: "q9", type: "answered", outcome: "correct" });
    await rec({ packId: KEY, conceptId: "c1", questionId: "q1", type: "answered", outcome: "incorrect" });
    await rec({ packId: KEY, conceptId: "c1", questionId: "q1", type: "card_reviewed", rating: 3 });
    expect(Object.keys(state.cards)).toContain("q1");

    const targets = await cardEventsOf(KEY, "q1", deps);
    expect(targets.map((e) => e.type).sort()).toEqual(["answered", "card_reviewed"]);
    deps.now += 60_000;
    state = await voidEvents(KEY, targets, { deps });
    expect(Object.keys(state.cards)).not.toContain("q1");
    // The right answer to another question still counts.
    expect(state.concepts.c1?.evidence.correct).toBe(1);
    expect(state.concepts.c1?.evidence.incorrect).toBe(0);
    // Nothing is left to take back, and a fresh load agrees.
    expect(await cardEventsOf(KEY, "q1", deps)).toEqual([]);
    expect(Object.keys((await loadStudyState(KEY, deps)).cards)).not.toContain("q1");
  });

  it("a later miss on the same question makes a new card", async () => {
    const deps = memoryStudyDeps();
    let state = await loadStudyState(KEY, deps);
    const first = await recordStudyEvent({ packId: KEY, conceptId: "c1", questionId: "q1", type: "answered", outcome: "incorrect" }, state, { deps });
    deps.now += 60_000;
    state = await voidEvents(KEY, [first.event], { deps });
    expect(Object.keys(state.cards)).toHaveLength(0);
    deps.now += 60_000;
    const again = await recordStudyEvent({ packId: KEY, conceptId: "c1", questionId: "q1", type: "answered", outcome: "incorrect" }, state, { deps });
    expect(Object.keys(again.state.cards)).toEqual(["q1"]);
  });
});
