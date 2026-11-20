import { describe, expect, it } from "vitest";
import { backends } from "./backends";
import { prepareSessions } from "./batcher";
import { MemorySyncTransport } from "./memory";
import { canonical, snapshot } from "./snapshot";
import { replay } from "./state";
import type { EventStore, SnapshotStore } from "./storage";
import { summarise } from "./summary";
import { loadPackState, recordEvent, syncOnce, type SyncDeps } from "./sync";
import { DAY, HOUR, MIN, T0, answer } from "./test-utils";
import type { Clock } from "./types";

const json = (value: unknown) => JSON.stringify(canonical(value));

function fakeClock(start = T0): Clock & { set(ts: number): void } {
  let t = start;
  return { now: () => t, set: (ts) => (t = ts) };
}

function makeDevice(backend: (typeof backends)[number], deviceId: string, transport: MemorySyncTransport, clock = fakeClock()) {
  const { events, snapshots } = backend.create();
  let n = 0;
  const record = (input: Parameters<typeof recordEvent>[1]) =>
    recordEvent({ store: events, clock, deviceId, newId: () => `${deviceId}-${++n}` }, input);
  const deps: SyncDeps = { store: events, snapshots, transport, clock };
  // Most sync tests force-seal the session in progress; the open-session rule has its own tests.
  return {
    events,
    snapshots,
    clock,
    record,
    deps,
    sync: () => syncOnce(deps, { force: true }),
    syncOpen: () => syncOnce(deps),
    load: (pack = "pack1") => loadPackState(deps, pack),
  };
}

describe("recordEvent", () => {
  it("stamps id, device and the injected clock's time, defaults the outcome to none, and writes to the outbox", async () => {
    const { events } = backends[0]!.create();
    const clock = fakeClock(T0 + 1234.9);
    const e = await recordEvent({ store: events, clock, deviceId: "phone", newId: () => "fixed" }, { packId: "p", conceptId: "c1", type: "explained" });
    expect(e).toEqual({ v: 1, id: "fixed", ts: T0 + 1234, deviceId: "phone", packId: "p", conceptId: "c1", type: "explained", outcome: "none" });
    expect(await events.readUnsent()).toEqual([e]);
  });

  it("keeps the optional fields it is given and generates a unique id by default", async () => {
    const { events } = backends[0]!.create();
    const deps = { store: events, clock: fakeClock(), deviceId: "d" };
    const a = await recordEvent(deps, {
      packId: "p",
      conceptId: "c1",
      type: "answered",
      questionId: "q1",
      outcome: "correct",
      confidence: 0.5,
      durationMs: 900,
    });
    const b = await recordEvent(deps, { packId: "p", conceptId: "c1", type: "explained" });
    expect(a).toMatchObject({ questionId: "q1", outcome: "correct", confidence: 0.5, durationMs: 900 });
    expect(a.id).not.toBe(b.id);
  });
});

describe.each(backends)("loadPackState: $name", (backend) => {
  it("builds from the full log the first time and stores a snapshot", async () => {
    const t = new MemorySyncTransport();
    const d = makeDevice(backend, "dev-a", t);
    await d.record({ packId: "pack1", conceptId: "c1", type: "answered", questionId: "q1", outcome: "incorrect" });
    const state = await d.load();
    expect(state.eventCount).toBe(1);
    expect((await d.snapshots.get("pack1"))?.seq).toBe(1);
  });

  it("then replays only the events that arrived since the snapshot, and matches a full replay", async () => {
    const t = new MemorySyncTransport();
    const d = makeDevice(backend, "dev-a", t);
    for (let i = 0; i < 5; i += 1) {
      d.clock.set(T0 + i * MIN);
      await d.record({ packId: "pack1", conceptId: "c1", type: "answered", questionId: "q1", outcome: "correct" });
    }
    await d.load();

    // from now on the full log must not be read: spy on it
    let fullReads = 0;
    const spy: EventStore = new Proxy(d.events, {
      get(target, prop) {
        if (prop === "readAll") return (...args: [string]) => (fullReads += 1, target.readAll(...args));
        const value = Reflect.get(target, prop) as unknown;
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    d.clock.set(T0 + 10 * MIN);
    await d.record({ packId: "pack1", conceptId: "c2", type: "answered", questionId: "q3", outcome: "partial" });
    const state = await loadPackState({ store: spy, snapshots: d.snapshots }, "pack1");
    expect(fullReads).toBe(0);
    expect(state.eventCount).toBe(6);
    expect(json(state)).toBe(json(replay(await d.events.readAll("pack1"), { packId: "pack1" })));
    expect((await d.snapshots.get("pack1"))?.seq).toBe(6);
  });

  it("falls back to a full replay when an older event arrives from another device", async () => {
    const t = new MemorySyncTransport();
    const d = makeDevice(backend, "dev-a", t);
    d.clock.set(T0 + HOUR);
    await d.record({ packId: "pack1", conceptId: "c1", type: "answered", questionId: "q1", outcome: "incorrect" });
    await d.load();
    // another device studied earlier, offline, and its events only arrive now
    await d.events.append([answer("correct", { id: "late", ts: T0, deviceId: "dev-b", questionId: "q1" })], { remote: true });
    const state = await d.load();
    expect(json(state)).toBe(json(replay(await d.events.readAll("pack1"), { packId: "pack1" })));
    expect(state.eventCount).toBe(2);
  });

  it("falls back to a full replay when the stored snapshot is from another model version", async () => {
    const t = new MemorySyncTransport();
    const d = makeDevice(backend, "dev-a", t);
    await d.record({ packId: "pack1", conceptId: "c1", type: "explained" });
    const stale = snapshot(replay(await d.events.readAll("pack1"), { packId: "pack1" }));
    await d.snapshots.put("pack1", { snapshot: { ...stale, modelVersion: 0 }, seq: 1 });
    expect((await d.load()).eventCount).toBe(1);
    expect((await d.snapshots.get("pack1"))?.snapshot.modelVersion).toBe(stale.modelVersion);
  });

  it("rebuilds when the time zone setting changes", async () => {
    const t = new MemorySyncTransport();
    const d = makeDevice(backend, "dev-a", t);
    await d.record({ packId: "pack1", conceptId: "c1", type: "explained" });
    await d.load();
    const state = await loadPackState(d.deps, "pack1", { tzOffsetMinutes: 330 });
    expect(state.config.tzOffsetMinutes).toBe(330);
  });

  it("returns an empty state for a pack with no events", async () => {
    const d = makeDevice(backend, "dev-a", new MemorySyncTransport());
    expect((await d.load("nothing")).eventCount).toBe(0);
  });

  it("does not hide errors that are not stale-snapshot errors", async () => {
    const { events } = backend.create();
    const broken: SnapshotStore = {
      get: async () => {
        throw new Error("disk on fire");
      },
      put: async () => undefined,
      delete: async () => undefined,
    };
    await expect(loadPackState({ store: events, snapshots: broken }, "pack1")).rejects.toThrow("disk on fire");
  });
});

describe.each(backends)("syncing devices: $name", (backend) => {
  async function twoDevicesStudyOffline() {
    const transport = new MemorySyncTransport();
    const phone = makeDevice(backend, "phone", transport);
    const laptop = makeDevice(backend, "laptop", transport);
    // both devices study the same concept while offline, interleaved in time
    for (let i = 0; i < 4; i += 1) {
      phone.clock.set(T0 + i * 20 * MIN);
      await phone.record({ packId: "pack1", conceptId: "c1", type: "answered", questionId: "q1", outcome: i % 2 ? "correct" : "incorrect" });
      laptop.clock.set(T0 + i * 20 * MIN + 10 * MIN);
      await laptop.record({ packId: "pack1", conceptId: "c1", type: "answered", questionId: "q2", outcome: "correct", confidence: 0.9 });
    }
    laptop.clock.set(T0 + HOUR);
    await laptop.record({ packId: "pack2", conceptId: "x1", type: "explained" });
    return { transport, phone, laptop };
  }

  it("two devices that studied offline converge to identical state, snapshot and summary, losing nothing", async () => {
    const { transport, phone, laptop } = await twoDevicesStudyOffline();
    const now = T0 + DAY;
    phone.clock.set(now);
    laptop.clock.set(now);

    const first = await phone.sync();
    expect(first.uploadedSessions).toHaveLength(1);
    const second = await laptop.sync();
    expect(second.downloadedEvents).toBe(4);
    await phone.sync(); // picks up the laptop's session

    const [onPhone, onLaptop] = [await phone.load(), await laptop.load()];
    expect(onPhone.eventCount).toBe(8);
    expect(json(onPhone)).toBe(json(onLaptop));
    expect(json(snapshot(onPhone))).toBe(json(snapshot(onLaptop)));
    expect(json(summarise(onPhone, now))).toBe(json(summarise(onLaptop, now)));
    expect(onPhone.concepts["c1"]?.evidence.attempts).toBe(8);

    // every event is in the cloud exactly once
    const ids = transport.sessions.flatMap((s) => s.events.map((e) => e.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(9);
  });

  it("writes the teacher summary for each pack that changed, and only for those", async () => {
    const { transport, phone, laptop } = await twoDevicesStudyOffline();
    const result = await laptop.sync();
    expect(result.summariesWritten).toEqual(["pack1", "pack2"]);
    expect(result.packs).toEqual(["pack1", "pack2"]);
    expect(transport.summaries.get("pack1")?.counts.attempts).toBe(8 - 4); // laptop's own 4 so far
    await phone.sync();
    expect(transport.summaries.get("pack1")?.counts.attempts).toBe(8);
    const quiet = await phone.sync();
    expect(quiet.summariesWritten).toEqual([]);
    expect(quiet.uploadedSessions).toEqual([]);
  });

  it("a failed upload is retried with the same session id and is never duplicated", async () => {
    const transport = new MemorySyncTransport();
    const d = makeDevice(backend, "dev-a", transport);
    await d.record({ packId: "pack1", conceptId: "c1", type: "explained" });

    transport.failNext = 1;
    const failed = await d.sync();
    expect(failed.uploadedSessions).toEqual([]);
    expect(failed.failedSessions).toHaveLength(1);
    expect(transport.sessions).toHaveLength(0);

    // more study happens before the retry
    d.clock.set(T0 + 5 * MIN);
    await d.record({ packId: "pack1", conceptId: "c1", type: "explained" });
    const retried = await d.sync();
    expect(retried.uploadedSessions[0]).toBe(failed.failedSessions[0]?.sessionId);
    expect(retried.uploadedSessions).toHaveLength(2);
    // a retry after a lost response (uploaded but never marked sent) does not duplicate either
    const ids = transport.sessions.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    const allIds = transport.sessions.flatMap((s) => s.events.map((e) => e.id));
    expect(new Set(allIds).size).toBe(2);
  });

  it("an upload whose response was lost can be sent again without creating a second copy", async () => {
    const transport = new MemorySyncTransport();
    const d = makeDevice(backend, "dev-a", transport);
    await d.record({ packId: "pack1", conceptId: "c1", type: "explained" });
    const [session] = await prepareSessions(d.events, { now: T0, force: true });
    await transport.uploadSession(session!); // arrived, but the device never heard back
    await d.sync(); // uploads the same sealed session again
    expect(transport.uploadCalls).toBe(2);
    expect(transport.sessions).toHaveLength(1);
  });

  it("keeps going and loses nothing when the download or a summary write fails", async () => {
    const transport = new MemorySyncTransport();
    const a = makeDevice(backend, "dev-a", transport);
    const b = makeDevice(backend, "dev-b", transport);
    await a.record({ packId: "pack1", conceptId: "c1", type: "explained" });
    await a.sync();
    await b.record({ packId: "pack1", conceptId: "c1", type: "hint_used", questionId: "q1" });

    // b's upload works, then the download fails (second network call)
    const original = transport.downloadSessions.bind(transport);
    transport.downloadSessions = async () => {
      throw new Error("offline");
    };
    const partial = await b.sync();
    expect(partial.uploadedSessions).toHaveLength(1);
    expect(partial.downloadError).toBeInstanceOf(Error);
    expect(await b.events.getCursor()).toBeNull();

    transport.downloadSessions = original;
    const healed = await b.sync();
    expect(healed.downloadError).toBeUndefined();
    expect(healed.downloadedEvents).toBe(1);
    expect((await b.load()).eventCount).toBe(2);

    transport.writeSummary = async () => {
      throw new Error("denied");
    };
    await a.record({ packId: "pack1", conceptId: "c1", type: "explained" });
    const noSummary = await a.sync();
    expect(noSummary.summariesWritten).toEqual([]);
    expect(noSummary.summaryFailures).toHaveLength(1);
    expect(noSummary.uploadedSessions).toHaveLength(1);
  });

  it("a device that was offline for a long time catches up on everything it missed", async () => {
    const transport = new MemorySyncTransport();
    const a = makeDevice(backend, "dev-a", transport);
    const b = makeDevice(backend, "dev-b", transport);
    for (let day = 0; day < 3; day += 1) {
      a.clock.set(T0 + day * DAY);
      await a.record({ packId: "pack1", conceptId: "c1", type: "answered", questionId: "q1", outcome: "correct" });
      await a.sync();
    }
    await b.sync();
    expect((await b.load()).eventCount).toBe(3);
    expect(json(await b.load())).toBe(json(await a.load()));
  });
});
