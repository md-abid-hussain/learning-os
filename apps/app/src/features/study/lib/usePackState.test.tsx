import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { PackState } from "@learning-os/learner-model";
import { announceRemoteStudyEvents } from "./studyEvents";
import { usePackState } from "./usePackState";

const h = vi.hoisted(() => ({
  log: [] as string[],
  loads: [] as { resolve: (s: unknown) => void; seen: string[] }[],
}));

vi.mock("./learner", async () => {
  const events = await import("./studyEvents");
  return {
    onStudyEvent: events.onStudyEvent,
    // Each read starts with a copy of the log as it is now and answers when the test says so.
    loadStudyState: () => new Promise((resolve) => h.loads.push({ resolve, seen: [...h.log] })),
    recordStudyEvent: async (input: { packId: string }, _current: unknown, options: { source?: unknown }) => {
      h.log.push("local");
      events.announceStudyEvent(input.packId, options.source);
      return { event: { id: "e1" }, state: { log: [...h.log] } };
    },
  };
});

const state = (log: string[]) => ({ log }) as unknown as PackState;
const deps = {} as never;

describe("usePackState", () => {
  it("a reload that read the log before a local write does not replace what that write showed", async () => {
    h.log = [];
    h.loads = [];
    const { result } = renderHook(() => usePackState("w~p1", deps));
    // The first load answers with an empty log.
    await act(async () => h.loads.shift()!.resolve(state([])));
    expect(result.current.status).toBe("ready");
    // Another device's events arrive: a reload starts and reads the log (still without the coming local write)...
    await act(async () => announceRemoteStudyEvents(["w~p1"]));
    const slow = h.loads.shift()!;
    // ...a local write lands meanwhile and the screen shows it...
    await act(async () => {
      const writing = result.current.record({ conceptId: "c", type: "answered" } as never);
      await Promise.resolve();
      h.loads.shift()!.resolve(state([])); // the write builds on the log it reads first
      await writing;
    });
    expect((result.current.state as unknown as { log: string[] }).log).toEqual(["local"]);
    // ...then the slow read answers with the older log: it must not be shown; the log is read again.
    await act(async () => slow.resolve(state([])));
    expect((result.current.state as unknown as { log: string[] }).log).toEqual(["local"]);
    const again = h.loads.shift();
    expect(again).toBeDefined();
    await act(async () => again!.resolve(state(again!.seen)));
    expect((result.current.state as unknown as { log: string[] }).log).toEqual(["local"]);
  });

  it("when two reloads overlap, the one that started last is shown even if it answers first", async () => {
    h.log = [];
    h.loads = [];
    const { result } = renderHook(() => usePackState("w~p2", deps));
    await act(async () => h.loads.shift()!.resolve(state(["initial"])));
    await act(async () => announceRemoteStudyEvents(["w~p2"]));
    const older = h.loads.shift()!;
    await act(async () => announceRemoteStudyEvents(["w~p2"]));
    const newer = h.loads.shift()!;
    await act(async () => newer.resolve(state(["new"])));
    await act(async () => older.resolve(state(["old"])));
    expect((result.current.state as unknown as { log: string[] }).log).toEqual(["new"]);
  });
});
