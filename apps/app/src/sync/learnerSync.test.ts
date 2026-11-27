import { afterEach, describe, expect, it, vi } from "vitest";

// learnerSync imports the whole app (Dexie, Firebase, the Kernel runtime): only the pieces under test are real.
const announced = vi.hoisted(() => vi.fn());
vi.mock("@/data/db", () => ({ personalDb: { name: "x" } }));
vi.mock("@/data/device", () => ({ dbNameForUid: () => "x", deviceOwner: () => null }));
vi.mock("@/data/seed", () => ({ sampleIds: () => ({ courses: new Set(), packs: new Set() }) }));
vi.mock("@/features/study/lib/store", () => ({ learnerStorage: () => ({ events: {}, snapshots: {} }) }));
vi.mock("@/features/classroom/lib/classPackRegistry", () => ({ classesOfPack: () => [], classOfPack: () => null, forgetClass: () => undefined }));
const setState = vi.hoisted(() => vi.fn());
vi.mock("@/kernel/runtime", () => ({ getRuntimeState: () => ({ sync: "synced" }), setSyncState: setState }));
vi.mock("@/kernel/storage", () => ({ storage: { get: () => null, set: () => undefined, remove: () => undefined } }));
vi.mock("./firestoreTransport", () => ({ createFirestoreTransport: () => ({}) }));
vi.mock("./recordRemote", () => ({ createRecordRemote: () => ({}) }));
vi.mock("./recordSync", () => ({ syncRecords: async () => ({ pulled: 0, pushed: 0, failed: 0, skipped: 0, held: 0, replaced: [], heldReplaced: [], tooLarge: [] }) }));
vi.mock("@/features/study/lib/studyEvents", () => ({ announceRemoteStudyEvents: (ids: string[]) => announced(ids) }));
vi.mock("./notices", () => ({ announceRecordRound: () => undefined }));
vi.mock("@learning-os/learner-model", () => ({ syncOnce: vi.fn(async () => ({})), systemClock: {} }));

import fc from "fast-check";
import { createForceGate, createPullGate, FORCE_MIN_GAP_MS, whileLeader } from "./learnerSync";

describe("the gap between forced rounds", () => {
  it("lets one forced round through, then holds the next to an ordinary round until the gap has passed", () => {
    let t = 1_000;
    const gate = createForceGate(() => t);
    expect(gate(true, false)).toBe(true);
    t += FORCE_MIN_GAP_MS - 1;
    expect(gate(true, false)).toBe(false);
    t += 2;
    expect(gate(true, false)).toBe(true);
  });
  it("never holds back what is not forced, and never holds back an exempt request (sign-out, a page being closed)", () => {
    let t = 0;
    const gate = createForceGate(() => t);
    expect(gate(false, false)).toBe(false);
    expect(gate(true, true)).toBe(true);
    t += 1;
    expect(gate(true, true)).toBe(true);
    expect(gate(false, true)).toBe(false);
  });
  it("an exempt forced round restarts the gap for the ones that are not", () => {
    let t = 0;
    const gate = createForceGate(() => t);
    expect(gate(true, true)).toBe(true);
    t += 1_000;
    expect(gate(true, false)).toBe(false);
    t += FORCE_MIN_GAP_MS;
    expect(gate(true, false)).toBe(true);
  });
});

/** Web Locks stand-in: exclusive per name, granted in the order asked, released when the callback's promise settles. */
function fakeLocks() {
  const queues = new Map<string, Array<() => void>>();
  const held = new Set<string>();
  const grant = async (name: string, cb: () => unknown) => {
    held.add(name);
    try {
      await cb();
    } finally {
      held.delete(name);
      queues.get(name)?.shift()?.();
    }
  };
  return {
    request: (name: string, options: { signal?: AbortSignal }, cb: () => unknown): Promise<void> =>
      new Promise((resolve, reject) => {
        const start = () => {
          if (options.signal?.aborted) return reject(new DOMException("aborted", "AbortError"));
          void grant(name, cb).then(resolve, reject);
        };
        if (!held.has(name)) return start();
        (queues.get(name) ?? queues.set(name, []).get(name)!).push(start);
        options.signal?.addEventListener("abort", () => {
          const q = queues.get(name) ?? [];
          const i = q.indexOf(start);
          if (i >= 0) {
            q.splice(i, 1);
            reject(new DOMException("aborted", "AbortError"));
          }
        });
      }),
  };
}

const settle = () => new Promise((r) => setTimeout(r, 5));
afterEach(() => vi.unstubAllGlobals());

describe("one tab syncs at a time", () => {
  it("only the tab holding the lock does the work; when it stops, the next one starts", async () => {
    vi.stubGlobal("navigator", { locks: fakeLocks() });
    const log: string[] = [];
    const tab = (name: string) => whileLeader("u1", () => {
      log.push(`${name}:start`);
      return () => void log.push(`${name}:stop`);
    });
    const stopA = tab("A");
    const stopB = tab("B");
    const stopC = tab("C");
    await settle();
    expect(log).toEqual(["A:start"]);
    stopA();
    await settle();
    expect(log).toEqual(["A:start", "A:stop", "B:start"]);
    // A tab that stops while it is still waiting never starts, and the lock passes over it.
    stopC();
    stopB();
    await settle();
    expect(log).toEqual(["A:start", "A:stop", "B:start", "B:stop"]);
  });

  it("different people never wait for each other", async () => {
    vi.stubGlobal("navigator", { locks: fakeLocks() });
    const log: string[] = [];
    whileLeader("u1", () => (log.push("u1"), () => undefined));
    whileLeader("u2", () => (log.push("u2"), () => undefined));
    await settle();
    expect(log.sort()).toEqual(["u1", "u2"]);
  });

  it("without Web Locks every tab runs at once (wasteful, never wrong)", () => {
    vi.stubGlobal("navigator", {});
    const work = vi.fn(() => () => undefined);
    whileLeader("u1", work);
    expect(work).toHaveBeenCalledTimes(1);
  });

  it("a lock request that fails for any reason but being stopped is logged and shown as attention, not swallowed", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    setState.mockClear();
    vi.stubGlobal("navigator", { locks: { request: () => Promise.reject(new Error("locks are broken")) } });
    whileLeader("u1", () => () => undefined);
    await settle();
    expect(warn).toHaveBeenCalled();
    expect(setState).toHaveBeenCalledWith("attention");
    warn.mockRestore();
  });

  it("being stopped while waiting is the normal end: no warning, no attention", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    setState.mockClear();
    vi.stubGlobal("navigator", { locks: fakeLocks() });
    whileLeader("u9", () => () => undefined); // holds the lock
    const stop = whileLeader("u9", () => () => undefined); // waits
    stop();
    await settle();
    expect(warn).not.toHaveBeenCalled();
    expect(setState).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe("the sign-in token before a round", () => {
  it("no round writes until the token is ready, and the next round does once it is", async () => {
    const { syncOnce } = await import("@learning-os/learner-model");
    vi.mocked(syncOnce).mockClear();
    vi.stubGlobal("navigator", { onLine: true });
    vi.stubGlobal("BroadcastChannel", undefined);
    let ready = false;
    const tokenReady = vi.fn(async () => ready);
    const { startLearnerSync, stopLearnerSync, requestSync } = await import("./learnerSync");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    startLearnerSync({} as never, "tok1", tokenReady);
    await settle();
    expect(tokenReady).toHaveBeenCalled();
    expect(syncOnce).not.toHaveBeenCalled(); // the first round was refused before it wrote anything
    ready = true;
    await requestSync({ force: true });
    await settle();
    expect(syncOnce).toHaveBeenCalled();
    stopLearnerSync();
    warn.mockRestore();
  });
});

describe("events from another device reach the open screens", () => {
  it("a round that downloaded events tells the screens which packs changed; one that did not, says nothing", async () => {
    const { syncOnce } = await import("@learning-os/learner-model");
    vi.stubGlobal("navigator", { onLine: true });
    vi.stubGlobal("BroadcastChannel", undefined);
    announced.mockClear();
    vi.mocked(syncOnce).mockResolvedValueOnce({ downloadedEvents: 2, packs: ["w~p1"] } as never);
    const { startLearnerSync, stopLearnerSync, requestSync } = await import("./learnerSync");
    startLearnerSync({} as never, "ev1");
    await settle();
    expect(announced).toHaveBeenCalledWith(["w~p1"]);
    announced.mockClear();
    vi.mocked(syncOnce).mockResolvedValueOnce({ downloadedEvents: 0, packs: ["w~p1"] } as never);
    await requestSync({ force: true });
    await settle();
    expect(announced).not.toHaveBeenCalled();
    stopLearnerSync();
  });
});

describe("a token that is not ready", () => {
  it("is asked again within seconds (a short backoff), then the ordinary rounds take over", async () => {
    vi.useFakeTimers();
    try {
      const { syncOnce } = await import("@learning-os/learner-model");
      vi.mocked(syncOnce).mockClear();
      vi.stubGlobal("navigator", { onLine: true });
      vi.stubGlobal("BroadcastChannel", undefined);
      let ready = false;
      const tokenReady = vi.fn(async () => ready);
      const { startLearnerSync, stopLearnerSync, TOKEN_RETRY_MS } = await import("./learnerSync");
      const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      startLearnerSync({} as never, "bo1", tokenReady);
      await vi.advanceTimersByTimeAsync(1);
      expect(tokenReady).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(TOKEN_RETRY_MS[0]! + 1);
      expect(tokenReady).toHaveBeenCalledTimes(2);
      ready = true;
      await vi.advanceTimersByTimeAsync(TOKEN_RETRY_MS[1]! + 1);
      expect(tokenReady).toHaveBeenCalledTimes(3);
      expect(syncOnce).toHaveBeenCalledTimes(1); // the round that finally had a token
      stopLearnerSync();
      warn.mockRestore();
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops retrying after the backoff list, leaving the ordinary five-minute rounds", async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal("navigator", { onLine: true });
      vi.stubGlobal("BroadcastChannel", undefined);
      const tokenReady = vi.fn(async () => false);
      const { startLearnerSync, stopLearnerSync, TOKEN_RETRY_MS } = await import("./learnerSync");
      const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      startLearnerSync({} as never, "bo2", tokenReady);
      await vi.advanceTimersByTimeAsync(TOKEN_RETRY_MS.reduce((a, b) => a + b, 0) + 5_000);
      expect(tokenReady).toHaveBeenCalledTimes(1 + TOKEN_RETRY_MS.length);
      stopLearnerSync();
      warn.mockRestore();
    } finally {
      vi.useRealTimers();
    }
  });

  it("a check that never answers counts as not ready instead of holding the round", async () => {
    vi.useFakeTimers();
    try {
      const { syncOnce } = await import("@learning-os/learner-model");
      vi.mocked(syncOnce).mockClear();
      vi.stubGlobal("navigator", { onLine: true });
      vi.stubGlobal("BroadcastChannel", undefined);
      const hung = vi.fn(() => new Promise<boolean>(() => undefined));
      const { startLearnerSync, stopLearnerSync } = await import("./learnerSync");
      const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      startLearnerSync({} as never, "bo3", hung);
      await vi.advanceTimersByTimeAsync(10_500);
      expect(syncOnce).not.toHaveBeenCalled();
      expect(setState).toHaveBeenLastCalledWith("attention");
      stopLearnerSync();
      warn.mockRestore();
    } finally {
      vi.useRealTimers();
    }
  });

  it("the strict upload for remove-my-data reports left-behind, so nothing is deleted", async () => {
    vi.stubGlobal("navigator", { onLine: true });
    vi.stubGlobal("BroadcastChannel", undefined);
    const { startLearnerSync, stopLearnerSync, uploadEverythingNow } = await import("./learnerSync");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    startLearnerSync({} as never, "bo4", async () => false);
    await settle();
    await expect(uploadEverythingNow("bo4")).resolves.toBe("left-behind");
    stopLearnerSync();
    warn.mockRestore();
  });
});

describe("a forced round held back by the gap", () => {
  it("tells its owner how long to wait, once per refusal", () => {
    let t = 1_000;
    const refused = vi.fn();
    const gate = createForceGate(() => t, 120_000, refused);
    expect(gate(true, false)).toBe(true);
    t += 30_000;
    expect(gate(true, false)).toBe(false);
    expect(refused).toHaveBeenCalledWith(90_000);
    expect(gate(false, false)).toBe(false); // an ordinary round is not a refusal
    expect(refused).toHaveBeenCalledTimes(1);
  });

  it("is run once the gap is over, not left to the next round", async () => {
    vi.useFakeTimers();
    try {
      const { syncOnce } = await import("@learning-os/learner-model");
      vi.mocked(syncOnce).mockClear();
      vi.stubGlobal("navigator", { onLine: true });
      vi.stubGlobal("BroadcastChannel", undefined);
      const { startLearnerSync, stopLearnerSync, requestSync, FORCE_MIN_GAP_MS } = await import("./learnerSync");
      startLearnerSync({} as never, "tr1");
      await vi.advanceTimersByTimeAsync(1);
      await requestSync({ force: true }); // forced now
      await vi.advanceTimersByTimeAsync(10_000);
      await requestSync({ force: true }); // inside the gap: an ordinary round now, a forced one later
      const forcedBefore = vi.mocked(syncOnce).mock.calls.filter((c) => (c[1] as { force: boolean }).force).length;
      expect(forcedBefore).toBe(1);
      await vi.advanceTimersByTimeAsync(FORCE_MIN_GAP_MS);
      const forcedAfter = vi.mocked(syncOnce).mock.calls.filter((c) => (c[1] as { force: boolean }).force).length;
      expect(forcedAfter).toBe(2);
      stopLearnerSync();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("a pull because the person came back", () => {
  it("is allowed at most once per gap, however often they switch (property)", () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: 5_000 }), { minLength: 1, maxLength: 200 }), fc.integer({ min: 1_000, max: 60_000 }), (steps, gap) => {
        let t = 0;
        const gate = createPullGate(() => t, gap);
        const allowed: number[] = [];
        for (const step of steps) {
          t += step;
          if (gate()) allowed.push(t);
        }
        expect(allowed.length).toBeGreaterThan(0); // the first is always allowed
        for (let i = 1; i < allowed.length; i++) expect(allowed[i]! - allowed[i - 1]!).toBeGreaterThanOrEqual(gap);
        // Nothing is held back that did not have to be: a call a full gap after the last allowed one is allowed.
        t += gap;
        expect(gate()).toBe(true);
      }),
    );
  });

  it("ten switches in a minute read at most twice, and the first and one a minute later are allowed", () => {
    let t = 0;
    const gate = createPullGate(() => t, 30_000);
    let allowed = 0;
    for (let i = 0; i < 10; i++) {
      t += 6_000;
      if (gate()) allowed += 1;
    }
    expect(allowed).toBe(2);
  });
});

describe("coming back to the page (the handlers, wired)", () => {
  const setVisibility = (state: "visible" | "hidden") => {
    Object.defineProperty(document, "visibilityState", { value: state, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  };

  async function started(uid: string, nav: { onLine: boolean }) {
    const { syncOnce } = await import("@learning-os/learner-model");
    vi.mocked(syncOnce).mockClear();
    vi.stubGlobal("navigator", nav);
    vi.stubGlobal("BroadcastChannel", undefined);
    const { startLearnerSync, stopLearnerSync } = await import("./learnerSync");
    startLearnerSync({} as never, uid);
    await vi.advanceTimersByTimeAsync(1);
    vi.mocked(syncOnce).mockClear(); // the round at start is not what is measured
    return { syncOnce, stopLearnerSync };
  }

  const forced = (calls: readonly unknown[][]) => calls.filter((c) => (c[1] as { force: boolean }).force).length;

  it("visible and focus arriving together are one pull; hiding is a forced round; ten switches in a minute are two pulls at most", async () => {
    vi.useFakeTimers();
    try {
      const { syncOnce, stopLearnerSync } = await started("wire1", { onLine: true });
      setVisibility("visible");
      window.dispatchEvent(new Event("focus"));
      await vi.advanceTimersByTimeAsync(10);
      expect(syncOnce).toHaveBeenCalledTimes(1);
      expect(forced(vi.mocked(syncOnce).mock.calls)).toBe(0);
      vi.mocked(syncOnce).mockClear();
      for (let i = 0; i < 10; i++) {
        await vi.advanceTimersByTimeAsync(6_000);
        setVisibility("hidden");
        await vi.advanceTimersByTimeAsync(10);
        setVisibility("visible");
        window.dispatchEvent(new Event("focus"));
        await vi.advanceTimersByTimeAsync(10);
      }
      const calls = vi.mocked(syncOnce).mock.calls;
      const pulls = calls.filter((c) => !(c[1] as { force: boolean }).force).length;
      expect(pulls).toBeLessThanOrEqual(2); // the pulls on coming back
      expect(forced(calls)).toBe(1); // hiding is held to the two-minute force gap, and a held one is no round at all until the gap ends
      expect(calls.length).toBeLessThanOrEqual(3);
      stopLearnerSync();
    } finally {
      vi.useRealTimers();
      Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    }
  });

  it("a hide held by the force gap runs no round now and one forced round when the gap ends", async () => {
    vi.useFakeTimers();
    try {
      const { syncOnce, stopLearnerSync } = await started("wire3", { onLine: true });
      const { FORCE_MIN_GAP_MS } = await import("./learnerSync");
      setVisibility("hidden"); // first hide: forced
      await vi.advanceTimersByTimeAsync(10);
      expect(forced(vi.mocked(syncOnce).mock.calls)).toBe(1);
      vi.mocked(syncOnce).mockClear();
      await vi.advanceTimersByTimeAsync(20_000);
      setVisibility("visible");
      setVisibility("hidden"); // second hide inside the gap: held
      await vi.advanceTimersByTimeAsync(10);
      const rounds = vi.mocked(syncOnce).mock.calls.filter((c) => (c[1] as { force: boolean }).force === false).length;
      expect(forced(vi.mocked(syncOnce).mock.calls)).toBe(0);
      expect(rounds).toBeLessThanOrEqual(1); // at most the pull on coming back, never a round for the held hide
      vi.mocked(syncOnce).mockClear();
      await vi.advanceTimersByTimeAsync(FORCE_MIN_GAP_MS);
      expect(forced(vi.mocked(syncOnce).mock.calls)).toBe(1); // the trailing forced round
      stopLearnerSync();
    } finally {
      vi.useRealTimers();
      Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    }
  });

  it("offline, coming back reads nothing and keeps the allowance for when the network is back", async () => {
    vi.useFakeTimers();
    try {
      const nav = { onLine: false };
      const { syncOnce, stopLearnerSync } = await started("wire2", nav);
      setVisibility("visible");
      window.dispatchEvent(new Event("focus"));
      await vi.advanceTimersByTimeAsync(10);
      expect(syncOnce).not.toHaveBeenCalled();
      nav.onLine = true;
      setVisibility("visible");
      await vi.advanceTimersByTimeAsync(10);
      expect(syncOnce).toHaveBeenCalledTimes(1); // not held for the pull that never happened
      stopLearnerSync();
    } finally {
      vi.useRealTimers();
    }
  });

  it("a pull that was not delivered gives its allowance back", () => {
    let t = 0;
    const gate = createPullGate(() => t, 30_000);
    expect(gate()).toBe(true);
    gate.release();
    expect(gate()).toBe(true); // released: allowed again at once
    expect(gate()).toBe(false); // this one was delivered: held
    t += 30_000;
    expect(gate()).toBe(true);
  });
});
