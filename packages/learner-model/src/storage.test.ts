import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import { backends } from "./backends";
import { openDexieStorage } from "./dexie";
import { MemorySyncTransport } from "./memory";
import { groupIntoSessions } from "./batcher";
import { replay } from "./state";
import { snapshot } from "./snapshot";
import { T0, answer, ev } from "./test-utils";

describe.each(backends)("event outbox: $name", (backend) => {
  it("appends events and is idempotent on event id", async () => {
    const { events } = backend.create();
    const e1 = answer("correct", { id: "a1", ts: T0 });
    const e2 = answer("incorrect", { id: "a2", ts: T0 + 1 });
    expect(await events.append([e1, e2])).toBe(2);
    expect(await events.append([e1, e2])).toBe(0);
    expect(await events.append([e2, answer("correct", { id: "a3", ts: T0 + 2 }), e2])).toBe(1);
    expect((await events.readUnsent()).map((e) => e.id)).toEqual(["a1", "a2", "a3"]);
  });

  it("appending an empty list does nothing", async () => {
    const { events } = backend.create();
    expect(await events.append([])).toBe(0);
    expect(await events.readUnsent()).toEqual([]);
  });

  it("reads unsent events in replay order, whatever order they were written in", async () => {
    const { events } = backend.create();
    await events.append([
      answer("correct", { id: "z", ts: T0 + 5 }),
      answer("correct", { id: "b", ts: T0, deviceId: "dev-b" }),
      answer("correct", { id: "a", ts: T0, deviceId: "dev-a" }),
    ]);
    expect((await events.readUnsent()).map((e) => e.id)).toEqual(["a", "b", "z"]);
  });

  it("returns events unchanged", async () => {
    const { events } = backend.create();
    const e = answer("partial", { id: "full", confidence: 0.4, durationMs: 1500 });
    await events.append([e]);
    expect(await events.readUnsent()).toEqual([e]);
  });

  it("keeps sealed sessions until they are marked sent, then stops returning their events as unsent", async () => {
    const { events } = backend.create();
    const written = [answer("correct", { id: "s1", ts: T0 }), answer("correct", { id: "s2", ts: T0 + 1 })];
    await events.append(written);
    const [session] = groupIntoSessions(written);
    await events.sealSession(session!);
    expect(await events.pendingSessions()).toEqual([session]);
    expect(await events.readUnsent()).toHaveLength(2);

    await events.markSessionSent(session!.id);
    expect(await events.pendingSessions()).toEqual([]);
    expect(await events.readUnsent()).toEqual([]);
    // marking again, or marking an unknown session, is harmless
    await events.markSessionSent(session!.id);
    await events.markSessionSent("nope");
    // the events stay in the local log for replay
    expect((await events.readAll("pack1")).map((e) => e.id)).toEqual(["s1", "s2"]);
  });

  it("sealing the same session id again keeps the first payload", async () => {
    const { events } = backend.create();
    const first = groupIntoSessions([answer("correct", { id: "k1" })])[0]!;
    await events.sealSession(first);
    await events.sealSession({ ...first, events: [], endedAt: 0 });
    expect(await events.pendingSessions()).toEqual([first]);
  });

  it("returns pending sessions oldest first", async () => {
    const { events } = backend.create();
    const late = groupIntoSessions([answer("correct", { id: "late", ts: T0 + 9 })])[0]!;
    const early = groupIntoSessions([answer("correct", { id: "early", ts: T0 })])[0]!;
    await events.sealSession(late);
    await events.sealSession(early);
    expect((await events.pendingSessions()).map((s) => s.id)).toEqual([early.id, late.id]);
  });

  it("marking a session sent leaves other sessions' events unsent", async () => {
    const { events } = backend.create();
    const one = answer("correct", { id: "m1", ts: T0 });
    const two = answer("correct", { id: "m2", ts: T0 + 3 * 3_600_000 });
    await events.append([one, two]);
    const [s1, s2] = groupIntoSessions([one, two]);
    await events.sealSession(s1!);
    await events.sealSession(s2!);
    await events.markSessionSent(s1!.id);
    expect((await events.readUnsent()).map((e) => e.id)).toEqual(["m2"]);
    expect((await events.pendingSessions()).map((s) => s.id)).toEqual([s2!.id]);
  });

  it("events downloaded from other devices are never unsent, and a known event is not re-added as remote", async () => {
    const { events } = backend.create();
    const mine = answer("correct", { id: "mine" });
    await events.append([mine]);
    expect(await events.append([mine, answer("correct", { id: "theirs", deviceId: "dev-b" })], { remote: true })).toBe(1);
    expect((await events.readUnsent()).map((e) => e.id)).toEqual(["mine"]);
    expect((await events.readAll("pack1")).map((e) => e.id).sort()).toEqual(["mine", "theirs"]);
  });

  it("reads events by pack, and those that arrived after a given local arrival number", async () => {
    const { events } = backend.create();
    await events.append([answer("correct", { id: "p1a", ts: T0 + 2 }), ev({ type: "explained", id: "p2a", packId: "pack2" })]);
    expect(await events.latestSeq()).toBe(2);
    const head = await events.readSince("pack1", 0);
    expect(head.events.map((e) => e.id)).toEqual(["p1a"]);
    expect(head.seq).toBe(2);

    await events.append([answer("correct", { id: "p1b", ts: T0 })]); // older timestamp, later arrival
    const tail = await events.readSince("pack1", head.seq);
    expect(tail.events.map((e) => e.id)).toEqual(["p1b"]);
    expect(tail.seq).toBe(3);
    expect((await events.readAll("pack1")).map((e) => e.id)).toEqual(["p1b", "p1a"]);
    expect(await events.readAll("missing")).toEqual([]);
  });

  it("latestSeq is 0 for an empty store", async () => {
    expect(await backend.create().events.latestSeq()).toBe(0);
  });

  it("stores the download position", async () => {
    const { events } = backend.create();
    expect(await events.getCursor()).toBeNull();
    await events.setCursor("17");
    expect(await events.getCursor()).toBe("17");
    await events.setCursor(null);
    expect(await events.getCursor()).toBeNull();
  });
});

describe.each(backends)("snapshot store: $name", (backend) => {
  it("is keyed by pack id", async () => {
    const { snapshots } = backend.create();
    expect(await snapshots.get("pack1")).toBeNull();
    const record = { snapshot: snapshot(replay([answer("correct")], { packId: "pack1" })), seq: 4 };
    await snapshots.put("pack1", record);
    await snapshots.put("pack2", { ...record, seq: 9 });
    expect(await snapshots.get("pack1")).toEqual(record);
    expect((await snapshots.get("pack2"))?.seq).toBe(9);
    await snapshots.put("pack1", { ...record, seq: 5 });
    expect((await snapshots.get("pack1"))?.seq).toBe(5);
    await snapshots.delete("pack1");
    expect(await snapshots.get("pack1")).toBeNull();
    expect(await snapshots.get("pack2")).not.toBeNull();
  });
});

describe("IndexedDB persistence", () => {
  it("keeps events, sealed sessions, snapshots and the cursor across a reload", async () => {
    const factory = new IDBFactory();
    const open = () => openDexieStorage("reload-test", { indexedDB: factory, IDBKeyRange });

    const before = open();
    const written = [answer("correct", { id: "r1", ts: T0 }), answer("incorrect", { id: "r2", ts: T0 + 1 })];
    await before.events.append(written);
    await before.events.sealSession(groupIntoSessions(written)[0]!);
    await before.events.setCursor("3");
    await before.snapshots.put("pack1", { snapshot: snapshot(replay(written, { packId: "pack1" })), seq: 2 });
    before.db.close();

    const after = open();
    expect((await after.events.readUnsent()).map((e) => e.id)).toEqual(["r1", "r2"]);
    expect(await after.events.pendingSessions()).toHaveLength(1);
    expect(await after.events.getCursor()).toBe("3");
    expect((await after.snapshots.get("pack1"))?.seq).toBe(2);
    // appending after the reload is still idempotent
    expect(await after.events.append(written)).toBe(0);
    after.db.close();
  });

  it("opens with the default database name when none is given", () => {
    const { db } = openDexieStorage(undefined, { indexedDB: new IDBFactory(), IDBKeyRange });
    expect(db.name).toBe("learning-os-learner-model");
    db.close();
  });
});

describe("in-memory sync transport", () => {
  it("stores a session once however often it is uploaded, and downloads only what is newer", async () => {
    const transport = new MemorySyncTransport();
    const [s1] = groupIntoSessions([answer("correct", { id: "t1" })]);
    await transport.uploadSession(s1!);
    await transport.uploadSession(s1!);
    expect(transport.uploadCalls).toBe(2);
    expect(transport.sessions).toHaveLength(1);

    const first = await transport.downloadSessions(null);
    expect(first.sessions).toHaveLength(1);
    const [s2] = groupIntoSessions([answer("correct", { id: "t2", deviceId: "dev-b" })]);
    await transport.uploadSession(s2!);
    const next = await transport.downloadSessions(first.cursor);
    expect(next.sessions.map((s) => s.id)).toEqual([s2!.id]);
    expect((await transport.downloadSessions(next.cursor)).sessions).toEqual([]);
  });

  it("rejects a session of more than 300 events and can simulate outages", async () => {
    const transport = new MemorySyncTransport();
    const events = Array.from({ length: 301 }, (_, i) => answer("correct", { id: `big${i}`, ts: T0 + i }));
    await expect(
      transport.uploadSession({ id: "big", deviceId: "dev-a", startedAt: T0, endedAt: T0 + 300, events }),
    ).rejects.toThrow(/300/);
    transport.failNext = 1;
    await expect(transport.downloadSessions(null)).rejects.toThrow(/Simulated/);
    await expect(transport.downloadSessions(null)).resolves.toBeDefined();
  });
});

describe.each(backends)("timestamps and pending summaries: $name", (backend) => {
  it("hands out strictly increasing timestamps, never below the clock", async () => {
    const { events } = backend.create();
    expect(await events.nextTs(1000.9)).toBe(1000);
    expect(await events.nextTs(1000)).toBe(1001);
    expect(await events.nextTs(500)).toBe(1002);
    expect(await events.nextTs(5000)).toBe(5000);
  });

  it("two concurrent callers get different timestamps", async () => {
    const { events } = backend.create();
    const stamps = await Promise.all([events.nextTs(10), events.nextTs(10), events.nextTs(10)]);
    expect(new Set(stamps).size).toBe(3);
  });

  it("keeps a set of packs owed a summary until each is cleared", async () => {
    const { events } = backend.create();
    expect(await events.pendingSummaries()).toEqual([]);
    await events.addPendingSummaries(["b", "a"]);
    await events.addPendingSummaries(["a", "c"]);
    expect(await events.pendingSummaries()).toEqual(["a", "b", "c"]);
    await events.clearPendingSummary("b");
    await events.clearPendingSummary("missing");
    expect(await events.pendingSummaries()).toEqual(["a", "c"]);
  });
});

describe("IndexedDB persistence of timestamps and pending summaries", () => {
  it("survives a reload, so a clock set back after a restart still cannot reorder events", async () => {
    const factory = new IDBFactory();
    const open = () => openDexieStorage("reload-ts", { indexedDB: factory, IDBKeyRange });
    const before = open();
    expect(await before.events.nextTs(9000)).toBe(9000);
    await before.events.addPendingSummaries(["pack1"]);
    before.db.close();
    const after = open();
    expect(await after.events.nextTs(10)).toBe(9001);
    expect(await after.events.pendingSummaries()).toEqual(["pack1"]);
    after.db.close();
  });
});
