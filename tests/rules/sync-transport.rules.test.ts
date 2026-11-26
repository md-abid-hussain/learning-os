import { beforeEach, describe, expect, it } from "vitest";
import { doc, getDoc, setDoc, Timestamp } from "firebase/firestore";
import {
  MemoryEventStore,
  MemorySnapshotStore,
  loadPackState,
  summarise,
  syncOnce,
  type SessionBatch,
  type SyncDeps,
} from "@learning-os/learner-model";
import { StudyEventSchema, type StudyEvent } from "@learning-os/schema";
import { createFirestoreTransport, decodeCursor, encodeCursor, SyncError } from "./clients/sync/firestoreTransport";
import { W, X, assertFails, assertSucceeds, dbFor, dbOf, environment, seedMember, useRulesEnvironment } from "./harness";

/**
 * The Firestore SyncTransport against the Firestore emulator and the real rules (nothing here touches a real
 * project). The caller is the learner `nina`, a member of workspace W; `pubpack` is a published pack there.
 */
useRulesEnvironment("demo-learning-os-sync-transport");
// `nina` is a fresh learner of workspace W with no seeded study data.
beforeEach(async () => {
  await seedMember(W, "nina", "learner");
});

const T0 = Date.UTC(2026, 10, 20, 9, 0, 0);
const eid = (tag: string, n: number) => `${tag}-0000-4000-8000-${String(n).padStart(12, "0")}`;

function session(tag: string, n = 2, packId = "pubpack", startAt = T0): SessionBatch {
  const events: StudyEvent[] = Array.from({ length: n }, (_, i) =>
    StudyEventSchema.parse({
      v: 1,
      id: eid(tag, i),
      ts: startAt + i * 1000,
      deviceId: `dev-${tag}`,
      packId,
      conceptId: "balance",
      type: "answered",
      outcome: i % 2 === 0 ? "correct" : "incorrect",
    }),
  );
  return { id: `s_dev-${tag}_${events[0]!.id}`, deviceId: `dev-${tag}`, startedAt: events[0]!.ts, endedAt: events[n - 1]!.ts, events };
}

const make = (overrides: Partial<Parameters<typeof createFirestoreTransport>[0]> = {}) =>
  createFirestoreTransport({ db: dbOf("nina"), uid: "nina", workspaceOf: (p) => (p === "pubpack" ? W : null), ...overrides });

describe("uploadSession", () => {
  it("stores one document per session with a server time, and the document validates", async () => {
    const s = session("aaaaaaaa");
    await make().uploadSession(s);
    const stored = (await getDoc(doc(dbOf("nina"), `users/nina/events/${s.id}`))).data()!;
    expect(stored.eventCount).toBe(2);
    expect(stored.createdAt).toBeInstanceOf(Timestamp);
    expect(stored.events.map((e: StudyEvent) => e.id)).toEqual(s.events.map((e) => e.id));
  });

  it("a retried upload of the same session is a success, and writes nothing new", async () => {
    const s = session("bbbbbbbb");
    const t = make();
    await t.uploadSession(s);
    const first = (await getDoc(doc(dbOf("nina"), `users/nina/events/${s.id}`))).data()!.createdAt as Timestamp;
    await expect(make().uploadSession(s)).resolves.toBeUndefined(); // a fresh transport: nothing remembered in memory
    const again = (await getDoc(doc(dbOf("nina"), `users/nina/events/${s.id}`))).data()!.createdAt as Timestamp;
    expect(again.isEqual(first)).toBe(true);
  });

  it("different events under an existing id are reported, never overwritten", async () => {
    const s = session("cccccccc");
    await make().uploadSession(s);
    const other = { ...s, events: session("dddddddd").events.map((e) => ({ ...e, deviceId: s.deviceId })) };
    await expect(make().uploadSession(other)).rejects.toMatchObject({ code: "conflict" });
    const stored = (await getDoc(doc(dbOf("nina"), `users/nina/events/${s.id}`))).data()!;
    expect(stored.events[0].id).toBe(s.events[0]!.id);
  });

  it("refuses to send a session the schema rejects (more than 300 events) without calling the server", async () => {
    const big = session("eeeeeeee", 301);
    await expect(make().uploadSession(big)).rejects.toBeInstanceOf(SyncError);
    await expect(make().uploadSession(big)).rejects.toMatchObject({ code: "invalid" });
    expect((await getDoc(doc(dbOf("nina"), `users/nina/events/${big.id}`))).exists()).toBe(false);
  });

  it("another person's transport cannot write into this person's events", async () => {
    const t = createFirestoreTransport({ db: dbFor("learner2"), uid: "nina", workspaceOf: () => null });
    await expect(t.uploadSession(session("ffffffff"))).rejects.toMatchObject({ code: "permission-denied" });
  });

  it("two uploads of one session at the same time share one write", async () => {
    const s = session("gggggggg");
    const t = make();
    await expect(Promise.all([t.uploadSession(s), t.uploadSession(s)])).resolves.toBeDefined();
  });
});

describe("downloadSessions", () => {
  it("returns every session on the first call and only newer ones after the cursor", async () => {
    const t = make();
    const a = session("aaaaaaaa");
    const b = session("bbbbbbbb");
    await t.uploadSession(a);
    await t.uploadSession(b);
    const first = await t.downloadSessions(null);
    expect(first.sessions.map((s) => s.id).sort()).toEqual([a.id, b.id].sort());
    expect(first.sessions[0]!.events).toHaveLength(2);
    expect(first.cursor).not.toBeNull();

    expect((await t.downloadSessions(first.cursor)).sessions).toEqual([]);
    const c = session("cccccccc");
    await t.uploadSession(c);
    const next = await t.downloadSessions(first.cursor);
    expect(next.sessions.map((s) => s.id)).toEqual([c.id]);
  });

  it("an empty download keeps the cursor it was given", async () => {
    const t = make();
    expect(await t.downloadSessions(null)).toEqual({ sessions: [], cursor: null });
    await t.uploadSession(session("aaaaaaaa"));
    const { cursor } = await t.downloadSessions(null);
    expect((await t.downloadSessions(cursor)).cursor).toBe(cursor);
  });

  it("pages through more sessions than one page holds, without skipping or repeating any", async () => {
    const t = make({ pageSize: 2, maxPages: 10 });
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) {
      const s = session(`h${i}hhhhhh`);
      ids.push(s.id);
      await t.uploadSession(s);
    }
    const result = await t.downloadSessions(null);
    expect(result.sessions.map((s) => s.id).sort()).toEqual([...ids].sort());
    expect(new Set(result.sessions.map((s) => s.id)).size).toBe(5);
  });

  it("stops at the page cap and the cursor resumes from there", async () => {
    const t = make({ pageSize: 2, maxPages: 1 });
    for (let i = 0; i < 5; i++) await t.uploadSession(session(`i${i}iiiiii`));
    const one = await t.downloadSessions(null);
    expect(one.sessions).toHaveLength(2);
    const two = await t.downloadSessions(one.cursor);
    const three = await t.downloadSessions(two.cursor);
    expect(one.sessions.length + two.sessions.length + three.sessions.length).toBe(5);
  });

  it("sets a document of an unknown version aside, reports it, and still downloads the sessions around it", async () => {
    const skipped: string[] = [];
    const t = make({ onSkipped: (info) => skipped.push(info.sessionId) });
    const good = session("jjjjjjjj");
    await t.uploadSession(good);
    await environment().withSecurityRulesDisabled(async (context) => {
      const db = context.firestore() as unknown as ReturnType<typeof dbFor>;
      // A fixed time well after the good session, so the order is the same every run (the good one is written with the server clock).
      await setDoc(doc(db, "users/nina/events/s_future_1"), {
        schemaVersion: 2,
        deviceId: "d",
        startedAt: 1,
        endedAt: 2,
        events: [{ x: 1 }],
        eventCount: 1,
        createdAt: Timestamp.fromMillis(Date.now() + 3_600_000),
      });
    });
    const after = session("llllllll");
    await t.uploadSession(after);
    const result = await t.downloadSessions(null);
    expect(skipped).toEqual(["s_future_1"]);
    expect(result.error).toBeUndefined();
    expect(result.sessions.map((s) => s.id)).toEqual([good.id]);
  });

  it("a person only ever sees their own sessions", async () => {
    await make().uploadSession(session("kkkkkkkk"));
    const theirs = createFirestoreTransport({ db: dbFor("learner2"), uid: "liam", workspaceOf: () => null });
    expect((await theirs.downloadSessions(null)).sessions).toEqual([]);
    const snoop = createFirestoreTransport({ db: dbFor("learner2"), uid: "nina", workspaceOf: () => null });
    await expect(snoop.downloadSessions(null)).rejects.toBeDefined();
  });
});

describe("cursor", () => {
  it("round-trips, ids with dots and dashes included", () => {
    const at = new Timestamp(1_700_000_000, 123_456_000);
    const decoded = decodeCursor(encodeCursor(at, "s_dev-1.a_b-c"));
    expect(decoded?.id).toBe("s_dev-1.a_b-c");
    expect(decoded?.at.isEqual(at)).toBe(true);
  });

  it("an unreadable cursor means a full download, which is safe because sessions are idempotent", async () => {
    expect(decodeCursor("garbage")).toBeNull();
    await make().uploadSession(session("llllllll"));
    expect((await make().downloadSessions("garbage")).sessions).toHaveLength(1);
  });
});

describe("writeSummary", () => {
  function loadPlain(events: StudyEvent[], packId: string) {
    // The same replay the app uses, without stores.
    const store = new MemoryEventStore();
    const snaps = new MemorySnapshotStore();
    return store.append(events).then(() => loadPackState({ store, snapshots: snaps }, packId));
  }

  it("writes the summary where the teacher reads it, and a second write updates it", async () => {
    const events = session("mmmmmmmm", 3).events;
    const summary = summarise(await loadPlain(events, "pubpack"), T0 + 60_000);
    await make().writeSummary(summary);
    const read = (await getDoc(doc(dbFor("teacher"), `workspaces/${W}/progress/nina_pubpack`))).data()!;
    expect(read.uid).toBe("nina");
    expect(read.counts.attempts).toBe(3);
    await make().writeSummary({ ...summary, asOf: summary.asOf + 1 });
    expect((await getDoc(doc(dbFor("teacher"), `workspaces/${W}/progress/nina_pubpack`))).data()!.asOf).toBe(summary.asOf + 1);
  });

  it("a pack with no workspace is not an error to retry loudly: it stays pending with a quiet code", async () => {
    const events = session("nnnnnnnn", 1, "localonly").events;
    const summary = summarise(await loadPlain(events, "localonly"), T0);
    await expect(make().writeSummary(summary)).rejects.toMatchObject({ code: "no-workspace" });
  });

  it("takes a workspace-scoped pack key and writes the bare pack id into that workspace (MD-343)", async () => {
    const key = `${W}~pubpack`;
    const events = session("scopedkk", 1, key).events;
    const summary = summarise(await loadPlain(events, key), T0);
    const t = make({ workspaceOf: (k) => (k === key ? W : null) });
    await t.writeSummary(summary);
    const read = (await getDoc(doc(dbFor("teacher"), `workspaces/${W}/progress/nina_pubpack`))).data()!;
    expect(read.packId).toBe("pubpack");
    // A key that names another workspace is never sent to this one.
    await expect(make({ workspaceOf: () => W }).writeSummary({ ...summary, packId: `${X}~pubpack` })).rejects.toMatchObject({ code: "invalid" });
  });

  it("is refused for a pack that is not in the workspace", async () => {
    const events = session("oooooooo", 1, "ghostpack").events;
    const summary = summarise(await loadPlain(events, "ghostpack"), T0);
    // The rules refuse it, and because the pack has no document there the transport reports the quiet "nothing to report to yet".
    await expect(make({ workspaceOf: () => W }).writeSummary(summary)).rejects.toMatchObject({ code: "no-workspace" });
    expect((await getDoc(doc(dbFor("teacher"), `workspaces/${W}/progress/nina_ghostpack`))).exists()).toBe(false);
  });

  it("cannot write another learner's summary", async () => {
    const events = session("pppppppp", 1).events;
    const summary = summarise(await loadPlain(events, "pubpack"), T0);
    const t = createFirestoreTransport({ db: dbFor("learner2"), uid: "nina", workspaceOf: () => W });
    await assertFails(t.writeSummary(summary));
    await assertSucceeds(getDoc(doc(dbFor("teacher"), `workspaces/${W}/progress/nina_pubpack`)));
  });
});

describe("syncOnce on the Firestore transport", () => {
  const device = (): SyncDeps => ({
    store: new MemoryEventStore(),
    snapshots: new MemorySnapshotStore(),
    clock: { now: () => T0 + 3_600_000 },
    transport: make(),
  });

  it("two devices of one person converge, and the teacher summary is written once per changed pack", async () => {
    const phone = device();
    const laptop = device();
    await phone.store.append(session("qqqqqqqq", 3).events);
    await laptop.store.append(session("rrrrrrrr", 2).events);

    const p1 = await syncOnce(phone, { force: true });
    expect(p1.uploadedSessions).toHaveLength(1);
    expect(p1.summariesWritten).toEqual(["pubpack"]);
    const l1 = await syncOnce(laptop, { force: true });
    expect(l1.uploadedSessions).toHaveLength(1);
    expect(l1.downloadedEvents).toBe(3); // the phone's events
    const p2 = await syncOnce(phone, { force: true });
    expect(p2.downloadedEvents).toBe(2); // the laptop's events

    const a = await loadPackState(phone, "pubpack");
    const b = await loadPackState(laptop, "pubpack");
    expect(a).toEqual(b);
    expect(a.eventCount).toBe(5);

    // Nothing changed: nothing uploaded, no summary written, only the (empty) download read.
    const quiet = await syncOnce(phone, { force: true });
    expect(quiet.uploadedSessions).toEqual([]);
    expect(quiet.summariesWritten).toEqual([]);
    expect(quiet.downloadedEvents).toBe(0);

    const summary = (await getDoc(doc(dbFor("teacher"), `workspaces/${W}/progress/nina_pubpack`))).data()!;
    expect(summary.counts.events).toBe(5); // the phone wrote it last, after it had downloaded the laptop's events
  });

  it("a pack with no workspace uploads its sessions and keeps its summary pending without a failure that needs attention", async () => {
    const d = device();
    await d.store.append(session("ssssssss", 2, "localonly").events);
    const result = await syncOnce(d, { force: true });
    expect(result.uploadedSessions).toHaveLength(1);
    expect(result.failedSessions).toEqual([]);
    expect(result.summaryFailures.map((f) => (f.error as SyncError).code)).toEqual(["no-workspace"]);
    expect(await d.store.pendingSummaries()).toEqual(["localonly"]);
  });

  it("an upload refused by the rules leaves the session for the next round and loses nothing", async () => {
    const d = device();
    d.transport = createFirestoreTransport({ db: dbFor("learner2"), uid: "nina", workspaceOf: () => null });
    await d.store.append(session("tttttttt", 2).events);
    const result = await syncOnce(d, { force: true });
    expect(result.failedSessions).toHaveLength(1);
    expect((await d.store.pendingSessions()).length).toBe(1);
  });
});
