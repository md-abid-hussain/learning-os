import { describe, expect, it } from "vitest";
import type { SyncResult } from "@learning-os/learner-model";
import { createSyncController, needsAttention, type SyncState } from "./controller";

const clean = (over: Partial<SyncResult> = {}): SyncResult => ({
  uploadedSessions: [],
  failedSessions: [],
  downloadedEvents: 0,
  invalidEvents: 0,
  packs: [],
  summariesWritten: [],
  summariesSkipped: [],
  summaryFailures: [],
  ...over,
});

/** A promise the test settles by hand. */
function gate<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

function setup(online = true) {
  const states: SyncState[] = [];
  const calls: { force: boolean }[] = [];
  const gates: ReturnType<typeof gate<SyncResult>>[] = [];
  let isOnline = online;
  const controller = createSyncController({
    run: (options) => {
      calls.push(options);
      const g = gate<SyncResult>();
      gates.push(g);
      return g.promise;
    },
    isOnline: () => isOnline,
    setState: (s) => states.push(s),
  });
  return { controller, states, calls, gates, setOnline: (v: boolean) => (isOnline = v) };
}

describe("needsAttention", () => {
  it("a clean round does not", () => expect(needsAttention(clean())).toBe(false));
  it("a failed upload, a failed download or a real summary failure does", () => {
    expect(needsAttention(clean({ failedSessions: [{ sessionId: "s", error: new Error("x") }] }))).toBe(true);
    expect(needsAttention(clean({ downloadError: new Error("x") }))).toBe(true);
    expect(needsAttention(clean({ summaryFailures: [{ packId: "p", error: { code: "permission-denied" } }] }))).toBe(true);
  });
  it("a pack with nobody to report to, or a write still in flight, does not", () => {
    expect(needsAttention(clean({ summaryFailures: [{ packId: "p", error: { code: "no-workspace" } }] }))).toBe(false);
    expect(needsAttention(clean({ summaryFailures: [{ packId: "p", error: { code: "in-flight" } }] }))).toBe(false);
  });
});

describe("sync controller", () => {
  it("shows syncing, then synced when the round was clean", async () => {
    const { controller, states, gates } = setup();
    const done = controller.request();
    expect(states).toEqual(["syncing"]);
    gates[0]!.resolve(clean());
    await done;
    expect(states).toEqual(["syncing", "synced"]);
  });

  it("shows attention when the round failed, and synced again after a clean one", async () => {
    const { controller, states, gates } = setup();
    const first = controller.request();
    gates[0]!.resolve(clean({ downloadError: new Error("offline") }));
    await first;
    const second = controller.request();
    gates[1]!.resolve(clean());
    await second;
    expect(states).toEqual(["syncing", "attention", "syncing", "synced"]);
  });

  it("does nothing while offline", async () => {
    const { controller, states, calls } = setup(false);
    await controller.request({ force: true });
    expect(calls).toEqual([]);
    expect(states).toEqual([]);
  });

  it("requests during a round become one follow-up round, forced if any request was", async () => {
    const { controller, calls, gates } = setup();
    const first = controller.request();
    const b = controller.request();
    const c = controller.request({ force: true });
    const d = controller.request();
    expect(calls).toEqual([{ force: false }]);
    gates[0]!.resolve(clean());
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toEqual([{ force: false }, { force: true }]);
    gates[1]!.resolve(clean());
    await Promise.all([first, b, c, d]);
    expect(calls).toHaveLength(2);
  });

  it("a request after the rounds finished starts a new round", async () => {
    const { controller, calls, gates } = setup();
    const first = controller.request();
    gates[0]!.resolve(clean());
    await first;
    const second = controller.request({ force: true });
    gates[1]!.resolve(clean());
    await second;
    expect(calls).toEqual([{ force: false }, { force: true }]);
  });
});

describe("sync controller failures", () => {
  it("a round that throws leaves the state at attention and the controller usable", async () => {
    const states: SyncState[] = [];
    let fail = true;
    const controller = createSyncController({
      run: async () => {
        if (fail) throw new Error("IndexedDB unavailable");
        return clean();
      },
      isOnline: () => true,
      setState: (s) => states.push(s),
    });
    await controller.request();
    expect(states).toEqual(["syncing", "attention"]);
    fail = false;
    await controller.request();
    expect(states.at(-1)).toBe("synced");
  });
});

describe("a forced round asked for while offline", () => {
  it("is run, forced, by the first request after the network is back, and only once", async () => {
    const { controller, calls, gates, setOnline } = setup(false);
    await controller.request({ force: true }); // offline: remembered, nothing runs
    expect(calls).toEqual([]);
    setOnline(true);
    const first = controller.request(); // the `online` event asks for an ordinary round
    expect(calls).toEqual([{ force: true }]);
    gates[0]!.resolve(clean());
    await first;
    const second = controller.request();
    expect(calls[1]).toEqual({ force: false });
    gates[1]!.resolve(clean());
    await second;
  });

  it("an ordinary request offline is not remembered", async () => {
    const { controller, calls, gates, setOnline } = setup(false);
    await controller.request();
    setOnline(true);
    const p = controller.request();
    expect(calls).toEqual([{ force: false }]);
    gates[0]!.resolve(clean());
    await p;
  });
});
