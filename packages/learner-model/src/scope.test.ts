import Dexie from "dexie";
import fc from "fast-check";
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import { splitStateDocId, stateDocId, type StudyEvent } from "@learning-os/schema";
import { openDexieStorage } from "./dexie";
import { MemoryEventStore, MemorySnapshotStore } from "./memory";
import { loadPackState } from "./sync";
import { T0, ev } from "./test-utils";

/**
 * Pack ids are only unique inside one workspace (MD-343), so the learner model keys everything by `stateDocId(workspace, pack)`.
 * These tests use that key as the model's pack id, and check the one-time upgrade of data written under bare pack ids.
 */

const workspaceId = fc.stringMatching(/^[A-Za-z0-9_-]{1,64}$/);
const packId = fc.stringMatching(/^[a-z0-9][a-z0-9_-]{0,63}$/);

describe("the workspace-and-pack key", () => {
  it("round-trips for every valid workspace and pack id, and two workspaces never share a key", () => {
    fc.assert(
      fc.property(workspaceId, workspaceId, packId, (w1, w2, p) => {
        expect(splitStateDocId(stateDocId(w1, p))).toEqual({ workspaceId: w1, packId: p });
        if (w1 !== w2) expect(stateDocId(w1, p)).not.toBe(stateDocId(w2, p));
      }),
    );
  });

  it("is not read as scoped when it is a bare pack id or malformed", () => {
    expect(splitStateDocId("algebra-1")).toBeNull();
    expect(splitStateDocId("~algebra-1")).toBeNull();
    expect(splitStateDocId("w1~")).toBeNull();
    expect(splitStateDocId("a~b~c")).toBeNull();
    fc.assert(fc.property(packId, (p) => splitStateDocId(p) === null));
  });
});

describe("the same pack id in two workspaces", () => {
  it("keeps each workspace's events and mastery apart, whatever the interleaving", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.record({ in: fc.constantFrom("W1", "W2"), ok: fc.boolean() }), { minLength: 1, maxLength: 40 }),
        async (steps) => {
          const store = new MemoryEventStore();
          const snapshots = new MemorySnapshotStore();
          const events: StudyEvent[] = steps.map((s, i) =>
            ev({
              type: "answered",
              questionId: `q${i}`,
              outcome: s.ok ? "correct" : "incorrect",
              ts: T0 + i,
              packId: stateDocId(s.in, "shared-pack"),
            }),
          );
          await store.append(events);
          for (const w of ["W1", "W2"]) {
            const state = await loadPackState({ store, snapshots }, stateDocId(w, "shared-pack"));
            const mine = steps.filter((s) => s.in === w);
            expect(state.eventCount).toBe(mine.length);
            expect(state.packId).toBe(stateDocId(w, "shared-pack"));
            const attempts = Object.values(state.concepts).reduce((n, c) => n + c.evidence.attempts, 0);
            expect(attempts).toBe(mine.length);
          }
        },
      ),
      { numRuns: 60 },
    );
  });
});

describe("upgrading a database written under bare pack ids", () => {
  const legacy = (packKey: string) => (packKey.includes("~") ? packKey : `Wlegacy~${packKey}`);
  const options = () => ({ indexedDB: new IDBFactory(), IDBKeyRange });

  /** The database as the previous version left it: schema version 1, bare pack ids. */
  async function seedV1(opts: ReturnType<typeof options>, name: string, events: StudyEvent[]) {
    const old = new Dexie(name, opts);
    old.version(1).stores({ events: "++seq, &id, packId, sent", sessions: "id, sent", snapshots: "packId", meta: "key" });
    await old.table("events").bulkAdd(events.map((event) => ({ id: event.id, packId: event.packId, sent: 0, event })));
    if (events.length > 0) {
      await old.table("sessions").add({
        id: "s1",
        sent: 0,
        startedAt: T0,
        session: { id: "s1", deviceId: "dev-a", startedAt: T0, endedAt: T0 + 1, events: events.slice(0, 1) },
      });
    }
    await old.table("snapshots").put({ packId: "algebra", record: { snapshot: {}, seq: 1 } });
    await old.table("meta").put({ key: "pendingSummaries", value: ["algebra", "Wnew~geometry", "geometry"] });
    old.close();
  }

  it("rewrites events, unsent sessions and pending summaries, and drops the snapshots", async () => {
    const opts = options();
    const events = [
      ev({ type: "explained", packId: "algebra", ts: T0 }),
      ev({ type: "explained", packId: "Wnew~geometry", ts: T0 + 1 }),
      ev({ type: "explained", packId: "geometry", ts: T0 + 2 }),
    ];
    await seedV1(opts, "upgrade-1", events);

    const { events: store, snapshots, db } = openDexieStorage("upgrade-1", opts, legacy);
    expect((await store.readAll("Wlegacy~algebra")).map((e) => e.id)).toEqual([events[0]!.id]);
    expect((await store.readAll("Wnew~geometry")).map((e) => e.id)).toEqual([events[1]!.id]);
    expect((await store.readAll("Wlegacy~geometry")).map((e) => e.id)).toEqual([events[2]!.id]);
    expect(await store.readAll("algebra")).toEqual([]);
    expect((await store.readAll("Wlegacy~algebra"))[0]!.packId).toBe("Wlegacy~algebra");
    expect((await store.pendingSessions())[0]!.events[0]!.packId).toBe("Wlegacy~algebra");
    expect(await store.pendingSummaries()).toEqual(["Wlegacy~algebra", "Wlegacy~geometry", "Wnew~geometry"]);
    expect(await snapshots.get("algebra")).toBeNull();
    db.close();
  });

  it("runs once: reopening, or opening a fresh database, changes nothing", async () => {
    const opts = options();
    await seedV1(opts, "upgrade-2", [ev({ type: "explained", packId: "algebra", ts: T0 })]);
    const first = openDexieStorage("upgrade-2", opts, legacy);
    await first.db.open();
    first.db.close();
    const again = openDexieStorage("upgrade-2", opts, (k) => `Wother~${k}`); // would rewrite again if it ran again
    expect((await again.events.readAll("Wlegacy~algebra")).length).toBe(1);
    again.db.close();

    const fresh = openDexieStorage("upgrade-3", options(), legacy);
    await fresh.events.append([ev({ type: "explained", packId: "Wx~p" })]);
    expect((await fresh.events.readAll("Wx~p")).length).toBe(1);
    fresh.db.close();
  });

  it("never loses or duplicates an event, and every event ends up under exactly one scoped key", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.record({ pack: fc.constantFrom("algebra", "geometry", "Wa~algebra", "Wb~algebra"), ts: fc.integer({ min: 0, max: 1000 }) }), { maxLength: 30 }),
        async (rows) => {
          const opts = options();
          const events = rows.map((r, i) => ev({ type: "explained", packId: r.pack, ts: T0 + r.ts, id: `p${i}` }));
          await seedV1(opts, "upgrade-prop", events);
          const { db, events: store } = openDexieStorage("upgrade-prop", opts, legacy);
          const all = (await db.events.toArray()).map((r) => r.event);
          expect(all.map((e) => e.id).sort()).toEqual(events.map((e) => e.id).sort());
          for (const e of all) expect(splitStateDocId(e.packId)).not.toBeNull();
          for (const e of events) expect((await store.readAll(legacy(e.packId))).some((x) => x.id === e.id)).toBe(true);
          db.close();
        },
      ),
      { numRuns: 25 },
    );
  });
});
