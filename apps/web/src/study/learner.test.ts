import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { loadStudyState, onStudyEvent, recordStudyEvent, studyDepsFor } from "./learner";
import { memoryStudyDeps } from "./testing";

describe("recordStudyEvent", () => {
  it("writes the event to the local log first, then folds it into the state", async () => {
    const deps = memoryStudyDeps();
    const state = await loadStudyState("sample-math-8", deps);
    const { event, state: next } = await recordStudyEvent(
      { packId: "sample-math-8", conceptId: "one-step-equations", type: "explained" },
      state,
      { deps },
    );

    expect(event).toMatchObject({ v: 1, deviceId: "test-device", packId: "sample-math-8", type: "explained", outcome: "none" });
    expect(await deps.events.readAll("sample-math-8")).toEqual([event]);
    expect(next.concepts["one-step-equations"]?.evidence.explained).toBe(1);
    // The same state a full reload gives.
    expect((await loadStudyState("sample-math-8", deps)).concepts["one-step-equations"]?.evidence.explained).toBe(1);
  });

  it("stamps each event later than the one before, even when the clock stands still", async () => {
    const deps = memoryStudyDeps();
    let state = await loadStudyState("sample-math-8", deps);
    const stamps: number[] = [];
    for (const type of ["explained", "hint_used", "solution_viewed"] as const) {
      const out = await recordStudyEvent({ packId: "sample-math-8", conceptId: "two-step-equations", questionId: "q-two-numeric", type }, state, { deps });
      state = out.state;
      stamps.push(out.event.ts);
    }
    expect(stamps[1]!).toBeGreaterThan(stamps[0]!);
    expect(stamps[2]!).toBeGreaterThan(stamps[1]!);
    expect(state.concepts["two-step-equations"]?.pending["q-two-numeric"]).toMatchObject({ hints: 1, solutionViewed: true });
  });

  it("keeps working when the clock is set back", async () => {
    const deps = memoryStudyDeps();
    let state = await loadStudyState("sample-math-8", deps);
    const first = await recordStudyEvent({ packId: "sample-math-8", conceptId: "variables-expressions", type: "explained" }, state, { deps });
    state = first.state;
    deps.now -= 3_600_000;
    const second = await recordStudyEvent({ packId: "sample-math-8", conceptId: "variables-expressions", type: "explained" }, state, { deps });
    expect(second.event.ts).toBeGreaterThan(first.event.ts);
    expect(second.state.concepts["variables-expressions"]?.evidence.explained).toBe(2);
  });

  it("tells other screens, but not the one that wrote it", async () => {
    const deps = memoryStudyDeps();
    const state = await loadStudyState("sample-math-8", deps);
    const heard: [string, unknown][] = [];
    const off = onStudyEvent((packId, source) => heard.push([packId, source]));
    const me = {};
    await recordStudyEvent({ packId: "sample-math-8", conceptId: "variables-expressions", type: "explained" }, state, { deps, source: me });
    off();
    expect(heard).toEqual([["sample-math-8", me]]);
  });
});

describe("studyDepsFor", () => {
  it("gives each signed-in person their own log, so a shared browser never mixes them", async () => {
    const a = studyDepsFor("uid-a");
    const b = studyDepsFor("uid-b");
    expect(studyDepsFor("uid-a")).toBe(a);
    const state = await loadStudyState("sample-math-8", a);
    await recordStudyEvent({ packId: "sample-math-8", conceptId: "variables-expressions", type: "explained" }, state, { deps: a });

    expect((await loadStudyState("sample-math-8", a)).eventCount).toBe(1);
    expect((await loadStudyState("sample-math-8", b)).eventCount).toBe(0);
    expect(await b.events.readAll("sample-math-8")).toEqual([]);
  });
});
