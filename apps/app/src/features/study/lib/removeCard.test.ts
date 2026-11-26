import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { loadStudyState, recordStudyEvent, voidEvents } from "./learner";
import { memoryStudyDeps } from "./testing";
import { usePackState } from "./usePackState";

const KEY = "k";
type Input = Parameters<typeof recordStudyEvent>[0];

async function setup() {
  const deps = memoryStudyDeps();
  let state = await loadStudyState(KEY, deps);
  const rec = async (input: Input) => {
    deps.now += 60_000;
    const r = await recordStudyEvent(input, state, { deps });
    state = r.state;
    return r.event;
  };
  return { deps, rec, get state() { return state; }, set state(s) { state = s; } };
}

describe("removing a card keeps what the learner did (MD-433)", () => {
  it("drops only the card: the miss, the review, the mastery and the day's activity stay", async () => {
    const s = await setup();
    await s.rec({ packId: KEY, conceptId: "c1", questionId: "q1", type: "answered", outcome: "incorrect" });
    await s.rec({ packId: KEY, conceptId: "c1", questionId: "q1", type: "card_reviewed", rating: 3 });
    const before = await loadStudyState(KEY, s.deps);
    expect(Object.keys(before.cards)).toEqual(["q1"]);
    await s.rec({ packId: KEY, conceptId: "c1", questionId: "q1", type: "card_removed" });
    const after = await loadStudyState(KEY, s.deps);
    expect(Object.keys(after.cards)).toEqual([]);
    expect(after.concepts.c1?.evidence).toEqual(before.concepts.c1?.evidence);
    expect(after.days).toEqual(before.days);
    expect(after.eventCount).toBe(before.eventCount);
  });

  it("is taken back by voiding it: the card returns with its schedule", async () => {
    const s = await setup();
    await s.rec({ packId: KEY, conceptId: "c1", questionId: "q1", type: "answered", outcome: "incorrect" });
    await s.rec({ packId: KEY, conceptId: "c1", questionId: "q1", type: "card_reviewed", rating: 3 });
    const withCard = await loadStudyState(KEY, s.deps);
    const removed = await s.rec({ packId: KEY, conceptId: "c1", questionId: "q1", type: "card_removed" });
    s.deps.now += 60_000;
    const back = await voidEvents(KEY, [removed], { deps: s.deps });
    expect(back.cards.q1).toEqual(withCard.cards.q1);
  });

  it("a later miss on the same question makes a new card, and an older client keeps it as a no-op", async () => {
    const s = await setup();
    await s.rec({ packId: KEY, conceptId: "c1", questionId: "q1", type: "answered", outcome: "incorrect" });
    await s.rec({ packId: KEY, conceptId: "c1", questionId: "q1", type: "card_removed" });
    const again = await s.rec({ packId: KEY, conceptId: "c1", questionId: "q1", type: "answered", outcome: "incorrect" });
    expect(again.type).toBe("answered");
    expect(Object.keys((await loadStudyState(KEY, s.deps)).cards)).toEqual(["q1"]);
  });
});

describe("usePackState (hook level)", () => {
  it("removes a card, and refuses a question that has none", async () => {
    const deps = memoryStudyDeps();
    const hook = renderHook(() => usePackState(KEY, deps));
    await waitFor(() => expect(hook.result.current.status).toBe("ready"));
    await act(async () => void (await hook.result.current.record({ conceptId: "c1", questionId: "q1", type: "answered", outcome: "incorrect" })));
    await waitFor(() => expect(Object.keys(hook.result.current.state?.cards ?? {})).toEqual(["q1"]));
    expect(await act(async () => hook.result.current.removeCard("nope"))).toBeNull();
    await act(async () => void (await hook.result.current.removeCard("q1")));
    await waitFor(() => expect(Object.keys(hook.result.current.state?.cards ?? {})).toEqual([]));
    hook.unmount();
  });

  it("shows another writer's take-back at once, and a write that races it does not bring the old state back", async () => {
    const deps = memoryStudyDeps();
    const hook = renderHook(() => usePackState(KEY, deps));
    await waitFor(() => expect(hook.result.current.status).toBe("ready"));
    let miss!: Awaited<ReturnType<typeof hook.result.current.record>>;
    await act(async () => void (miss = await hook.result.current.record({ conceptId: "c1", questionId: "q1", type: "answered", outcome: "incorrect" })));
    await waitFor(() => expect(Object.keys(hook.result.current.state?.cards ?? {})).toEqual(["q1"]));
    // The tutor's Undo: a void written by someone else (no `source`), while this screen holds the old state.
    deps.now += 60_000;
    await act(async () => void (await voidEvents(KEY, [miss], { deps })));
    await waitFor(() => expect(Object.keys(hook.result.current.state?.cards ?? {})).toEqual([]));
    // The next write from this screen builds on the log, not on the stale state.
    await act(async () => void (await hook.result.current.record({ conceptId: "c2", questionId: "q2", type: "answered", outcome: "correct" })));
    const state = hook.result.current.state!;
    expect(Object.keys(state.cards)).toEqual([]);
    expect(state.concepts.c1?.evidence.attempts ?? 0).toBe(0);
    expect(state.concepts.c2?.evidence.correct).toBe(1);
    hook.unmount();
  });
});
