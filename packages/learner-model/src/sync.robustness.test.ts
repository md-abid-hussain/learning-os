import { describe, expect, it } from "vitest";
import { backends } from "./backends";
import { MemorySyncTransport } from "./memory";
import { canonical } from "./snapshot";
import { replay } from "./state";
import type { SnapshotStore } from "./storage";
import { applyLocalEvent, loadPackState, recordEvent, syncOnce, type SyncDeps } from "./sync";
import { DAY, HOUR, MIN, T0, answer } from "./test-utils";
import type { Clock } from "./types";

const json = (value: unknown) => JSON.stringify(canonical(value));

function fakeClock(start = T0): Clock & { set(ts: number): void } {
  let t = start;
  return { now: () => t, set: (ts) => (t = ts) };
}

function makeDevice(backend: (typeof backends)[number], deviceId: string, transport: MemorySyncTransport) {
  const { events, snapshots } = backend.create();
  const clock = fakeClock();
  let n = 0;
  const record = (input: Parameters<typeof recordEvent>[1]) =>
    recordEvent({ store: events, clock, deviceId, newId: () => `${deviceId}-${++n}` }, input);
  const deps: SyncDeps = { store: events, snapshots, transport, clock };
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

describe.each(backends)("summaries: $name", (backend) => {
  it("writes no summary in a round whose download failed, so a partial log cannot overwrite a better summary", async () => {
    const transport = new MemorySyncTransport();
    const a = makeDevice(backend, "dev-a", transport);
    const b = makeDevice(backend, "dev-b", transport);
    for (let i = 0; i < 3; i += 1) {
      a.clock.set(T0 + i * MIN);
      await a.record({ packId: "pack1", conceptId: "c1", type: "answered", questionId: "q1", outcome: "correct" });
    }
    await a.sync();
    await b.sync(); // b downloads a's events and writes the full summary
    expect(transport.summaries.get("pack1")?.counts.attempts).toBe(3);

    // c has never downloaded anything: its log lacks the other devices' events
    const c = makeDevice(backend, "dev-c", transport);
    await c.record({ packId: "pack1", conceptId: "c1", type: "answered", questionId: "q1", outcome: "partial" });
    const original = transport.downloadSessions.bind(transport);
    transport.downloadSessions = async () => {
      throw new Error("offline");
    };
    const failed = await c.sync();
    expect(failed.uploadedSessions).toHaveLength(1);
    expect(failed.summariesWritten).toEqual([]);
    expect(failed.summariesSkipped).toEqual(["pack1"]);
    expect(transport.summaries.get("pack1")?.counts.attempts).toBe(3); // untouched
    expect(await c.events.pendingSummaries()).toEqual(["pack1"]);

    transport.downloadSessions = original;
    const healed = await c.sync();
    expect(healed.summariesWritten).toEqual(["pack1"]);
    expect(transport.summaries.get("pack1")?.counts.attempts).toBe(4); // a's 3 and c's 1, now complete
    expect(await c.events.pendingSummaries()).toEqual([]);
  });

  it("retries a failed summary write on the next sync, even when nothing else changed", async () => {
    const transport = new MemorySyncTransport();
    const a = makeDevice(backend, "dev-a", transport);
    await a.record({ packId: "pack1", conceptId: "c1", type: "explained" });
    const realWrite = transport.writeSummary.bind(transport);
    transport.writeSummary = async () => {
      throw new Error("denied");
    };
    const first = await a.sync();
    expect(first.uploadedSessions).toHaveLength(1);
    expect(first.summariesWritten).toEqual([]);
    expect(first.summaryFailures).toHaveLength(1);
    expect(first.summaryFailures[0]).toMatchObject({ packId: "pack1" });
    expect((first.summaryFailures[0]?.error as Error).message).toBe("denied");
    expect(await a.events.pendingSummaries()).toEqual(["pack1"]);

    transport.writeSummary = realWrite;
    const second = await a.sync(); // no new uploads or downloads
    expect(second.packs).toEqual([]);
    expect(second.summariesWritten).toEqual(["pack1"]);
    expect(transport.summaries.get("pack1")?.counts.events).toBe(1);
    expect((await a.sync()).summariesWritten).toEqual([]);
  });

  it("reports an error while building a summary instead of hiding it", async () => {
    const transport = new MemorySyncTransport();
    const a = makeDevice(backend, "dev-a", transport);
    await a.record({ packId: "pack1", conceptId: "c1", type: "explained" });
    const broken: SnapshotStore = {
      get: async () => {
        throw new Error("disk");
      },
      put: async () => undefined,
      delete: async () => undefined,
    };
    const result = await syncOnce({ ...a.deps, snapshots: broken }, { force: true });
    expect(result.summaryFailures.map((f) => (f.error as Error).message)).toEqual(["disk"]);
    expect(await a.events.pendingSummaries()).toEqual(["pack1"]);
  });

  it("does not upload the session in progress unless forced, and never makes one session per sync", async () => {
    const transport = new MemorySyncTransport();
    const a = makeDevice(backend, "dev-a", transport);
    for (let i = 0; i < 6; i += 1) {
      a.clock.set(T0 + i * 2 * MIN);
      await a.record({ packId: "pack1", conceptId: "c1", type: "explained" });
      expect((await a.syncOpen()).uploadedSessions).toEqual([]);
    }
    expect(transport.sessions).toHaveLength(0);
    a.clock.set(T0 + 3 * HOUR);
    const idle = await a.syncOpen();
    expect(idle.uploadedSessions).toHaveLength(1);
    expect(transport.sessions[0]?.events).toHaveLength(6);

    a.clock.set(T0 + 3 * HOUR + MIN);
    await a.record({ packId: "pack1", conceptId: "c1", type: "explained" });
    expect((await a.syncOpen()).uploadedSessions).toEqual([]);
    expect((await a.sync()).uploadedSessions).toHaveLength(1); // forced, e.g. page hide
  });
});

describe.each(backends)("downloaded events are validated: $name", (backend) => {
  it("skips invalid events, counts them, strips unknown fields, and still advances the cursor", async () => {
    const transport = new MemorySyncTransport();
    const a = makeDevice(backend, "dev-a", transport);
    const mk = (id: string, ts: number, extra: Record<string, unknown> = {}) => ({
      ...answer("correct", { id, deviceId: "dev-x", ts }),
      ...extra,
    });
    await transport.uploadSession({
      id: "s_remote",
      deviceId: "dev-x",
      startedAt: T0,
      endedAt: T0 + 5,
      events: [
        mk("good", T0),
        mk("bad1", T0 + 1, { outcome: "excellent" }),
        mk("bad2", T0 + 2, { v: 2 }),
        mk("bad3", T0 + 3, { packId: "" }),
        mk("bad4", T0 + 4, { confidence: 7 }),
        mk("good2", T0 + 5, { answerText: "my secret" }),
      ] as never,
    });
    const result = await a.sync();
    expect(result.invalidEvents).toBe(4);
    expect(result.downloadedEvents).toBe(2);
    expect(await a.events.getCursor()).toBe("1");
    const state = await a.load();
    expect(state.eventCount).toBe(2);
    expect(Number.isNaN(state.concepts["c1"]?.score)).toBe(false);
    expect(JSON.stringify(await a.events.readAll("pack1"))).not.toContain("my secret");
    expect((await a.sync()).invalidEvents).toBe(0);
  });

  it("ignores a session whose events field is not a list", async () => {
    const transport = new MemorySyncTransport();
    const a = makeDevice(backend, "dev-a", transport);
    await transport.uploadSession({ id: "weird", deviceId: "x", startedAt: 0, endedAt: 0, events: "nope" as never });
    const result = await a.sync();
    expect(result.downloadedEvents).toBe(0);
    expect(result.downloadError).toBeUndefined();
  });
});

describe.each(backends)("timestamps and clock skew: $name", (backend) => {
  const note = { packId: "pack1", conceptId: "c1", type: "explained" } as const;

  it("never repeats a timestamp, and never goes backwards when the clock is set back", async () => {
    const { events } = backend.create();
    const clock = fakeClock(T0);
    const deps = { store: events, clock, deviceId: "dev-a" };
    const stamps: number[] = [];
    const stamp = async () => stamps.push((await recordEvent(deps, note)).ts);
    for (let i = 0; i < 3; i += 1) await stamp();
    clock.set(T0 - 5 * DAY); // clock set back
    await stamp();
    clock.set(T0 + 10);
    await stamp();
    clock.set(T0 + HOUR);
    await stamp();
    expect(stamps).toEqual([T0, T0 + 1, T0 + 2, T0 + 3, T0 + 10, T0 + HOUR]);
    expect((await events.readUnsent()).map((e) => e.ts)).toEqual(stamps);
  });

  it("keeps same-millisecond events in the order they happened, not in random id order", async () => {
    const { events } = backend.create();
    let n = 100;
    const deps = { store: events, clock: fakeClock(T0), deviceId: "dev-a", newId: () => String(n--) }; // ids go DOWN
    const first = await recordEvent(deps, { ...note, type: "answered", questionId: "q1", outcome: "incorrect" });
    const second = await recordEvent(deps, { ...note, type: "answered", questionId: "q1", outcome: "correct" });
    expect(first.ts).toBeLessThan(second.ts);
    const state = replay(await events.readAll("pack1"), { packId: "pack1" });
    expect(state.concepts["c1"]?.questions["q1"]).toMatchObject({ firstOutcome: "incorrect", lastOutcome: "correct" });
  });

  it("a future-dated event from another device keeps state equal to a full replay, and the UI helper never throws", async () => {
    const d = makeDevice(backend, "dev-a", new MemorySyncTransport());
    d.clock.set(T0);
    await d.record({ ...note, type: "answered", questionId: "q1", outcome: "incorrect" });
    await d.load();

    // another device with a clock a day fast: its newest event is "in the future"
    await d.events.append([answer("correct", { id: "future", ts: T0 + DAY, deviceId: "dev-fast", questionId: "q2" })], {
      remote: true,
    });
    let state = await d.load();
    expect(state.eventWatermark?.id).toBe("future");

    // new local events now sort before the watermark, so applyEvent alone would throw
    for (let i = 1; i <= 3; i += 1) {
      d.clock.set(T0 + i * MIN);
      const event = await d.record({ ...note, type: "answered", questionId: "q1", outcome: "correct" });
      state = await applyLocalEvent(d.events, state, event);
      expect(json(state)).toBe(json(replay(await d.events.readAll("pack1"), { packId: "pack1" })));
      expect(json(await d.load())).toBe(json(state));
    }
    expect(state.eventCount).toBe(5);
  });

  it("applyLocalEvent applies in place when the order is normal, and passes other errors on", async () => {
    const { events } = backend.create();
    const deps = { store: events, clock: fakeClock(T0), deviceId: "dev-a" };
    const e1 = await recordEvent(deps, note);
    let state = await applyLocalEvent(events, replay([], { packId: "pack1" }), e1);
    const e2 = await recordEvent(deps, note);
    state = await applyLocalEvent(events, state, e2);
    expect(state.eventCount).toBe(2);
    await expect(applyLocalEvent(events, state, { ...e2, id: "x", packId: "other" })).rejects.toThrow(RangeError);
  });

  it("records the flashcard button pressed", async () => {
    const { events } = backend.create();
    const e = await recordEvent(
      { store: events, clock: fakeClock(), deviceId: "d" },
      { packId: "pack1", conceptId: "c1", type: "card_reviewed", questionId: "q1", rating: 4 },
    );
    expect(e.rating).toBe(4);
  });
});
