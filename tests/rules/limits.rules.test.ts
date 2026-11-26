import { describe, expect, it } from "vitest";
import { collection, collectionGroup, doc, getDoc, getDocs, query, where, setDoc, updateDoc, writeBatch, serverTimestamp } from "firebase/firestore";
import { W, assertFails, environment, assertSucceeds, chunkData, dbFor, memberData, wsData, deviceData, eventsData, noteData, packData, profileData, snapshotData, stateData, usageData, useRulesEnvironment, versionData } from "./harness";

/**
 * MD-345: volume limits that need no counter. A guest (free, anonymous) writes nothing under users/{uid}; the largest batch the
 * app really sends (pack + version + chunks) is accepted whole by the rules; and a refused learner-state write changes nothing.
 * `gus` is a guest, `lena` a signed-in learner, `olive` the owner of workspace W.
 */
useRulesEnvironment("demo-learning-os-limits");

const guest = () => dbFor("guest");
const lena = () => dbFor("learner");

describe("a guest that linked to an account (same uid) writes once the token says so", () => {
  const first = [
    ["events", (db: ReturnType<typeof guest>) => setDoc(doc(db, "users/linked1/events/session-0001"), eventsData())],
    ["profile", (db: ReturnType<typeof guest>) => setDoc(doc(db, "users/linked1"), profileData())],
  ] as const;
  for (const [name, write] of first) {
    it(`${name}: refused with the token cached from the guest's time, accepted after the token is refreshed (app: ensureAccountToken)`, async () => {
      const stale = environment().authenticatedContext("linked1", { firebase: { sign_in_provider: "anonymous" } }).firestore() as unknown as ReturnType<typeof guest>;
      const fresh = environment().authenticatedContext("linked1", { firebase: { sign_in_provider: "google.com" } }).firestore() as unknown as ReturnType<typeof guest>;
      await assertFails(write(stale));
      await assertSucceeds(write(fresh));
    });
  }
});

describe("a guest writes nothing under users/{uid}", () => {
  const writes: [string, (db: ReturnType<typeof guest>, uid: string) => Promise<unknown>][] = [
    ["profile", (db, uid) => setDoc(doc(db, `users/${uid}`), profileData())],
    ["device", (db, uid) => setDoc(doc(db, `users/${uid}/devices/d1`), deviceData())],
    ["session events", (db, uid) => setDoc(doc(db, `users/${uid}/events/session-0001`), eventsData())],
    ["learner state", (db, uid) => setDoc(doc(db, `users/${uid}/state/${W}~pubpack`), stateData())],
    ["note", (db, uid) => setDoc(doc(db, `users/${uid}/notes/n1`), noteData())],
    ["usage", (db, uid) => setDoc(doc(db, `users/${uid}/usage/20261121`), usageData())],
  ];
  for (const [name, write] of writes) {
    it(`${name}: refused for a guest, accepted for the signed-in owner`, async () => {
      await assertFails(write(guest(), "gus"));
      await assertSucceeds(write(dbFor("other"), "otto")); // otto has no seeded documents, so each is a plain create
    });
  }

  it("a guest still reads and deletes what is already theirs (a guest that was linked keeps its data)", async () => {
    await assertSucceeds(getDocs(collection(guest(), "users", "gus", "events")));
    await assertSucceeds(getDoc(doc(guest(), "users/gus")));
  });

  it("a guest cannot fill storage by writing many events", async () => {
    const results = await Promise.allSettled(Array.from({ length: 20 }, (_, i) => setDoc(doc(guest(), `users/gus/events/flood-${String(i).padStart(4, "0")}`), eventsData(300))));
    expect(results.every((r) => r.status === "rejected")).toBe(true);
  });
});

describe("the largest batch the app sends is accepted whole", () => {
  const ws = (p: string) => `workspaces/${W}/${p}`;

  /** The client's limits (apps/app/src/features/classroom/lib/cloudStore.ts): up to 100 writes and 4 MiB of payload per commit. */
  it("pack + version + 98 chunks, about 4 MiB of payload, in one commit", async () => {
    const db = dbFor("owner");
    const batch = writeBatch(db);
    batch.set(doc(db, ws("packs/bigpack")), packData());
    batch.set(doc(db, ws("packs/bigpack/versions/1")), versionData(1, { chunkIds: ["concepts-0"] }));
    const size = Math.floor((4 * 1024 * 1024) / 98);
    for (let i = 0; i < 98; i++) batch.set(doc(db, ws(`packs/bigpack/versions/1/chunks/concepts-${i}`)), chunkData(size, { index: i }));
    await assertSucceeds(batch.commit());
    expect((await getDocs(collection(db, ws("packs/bigpack/versions/1/chunks")))).size).toBe(98);
  }, 120_000);

  it("four chunks of the largest size (900 KB each) with the pack and version", async () => {
    const db = dbFor("owner");
    const batch = writeBatch(db);
    batch.set(doc(db, ws("packs/fatpack")), packData());
    batch.set(doc(db, ws("packs/fatpack/versions/1")), versionData(1));
    for (let i = 0; i < 4; i++) batch.set(doc(db, ws(`packs/fatpack/versions/1/chunks/concepts-${i}`)), chunkData(900 * 1024, { index: i }));
    await assertSucceeds(batch.commit());
  }, 120_000);

  it("the publish step (version and pack updated together) is accepted", async () => {
    const db = dbFor("owner");
    const draft = writeBatch(db);
    draft.set(doc(db, ws("packs/pubpack2")), packData());
    draft.set(doc(db, ws("packs/pubpack2/versions/1")), versionData(1));
    draft.set(doc(db, ws("packs/pubpack2/versions/1/chunks/concepts-0")), chunkData(100));
    await assertSucceeds(draft.commit());
    const publish = writeBatch(db);
    publish.update(doc(db, ws("packs/pubpack2/versions/1")), { status: "published", checksum: "a".repeat(64), publishedAt: serverTimestamp() });
    publish.update(doc(db, ws("packs/pubpack2")), { currentVersion: 1, visibility: "published", updatedAt: serverTimestamp() });
    await assertSucceeds(publish.commit());
  }, 120_000);
});

describe("a refused learner-state write is harmless", () => {
  const key = `users/lena/state/${W}~pubpack`;

  it("a state over a limit (more than 5000 cards) is refused, and the stored state and later writes are untouched", async () => {
    await assertSucceeds(setDoc(doc(lena(), key), stateData()));
    const cards = Object.fromEntries(Array.from({ length: 5001 }, (_, i) => [`k${i}`, { a: 1 }]));
    await assertFails(setDoc(doc(lena(), key), stateData({ snapshot: snapshotData("pubpack", {}, { cards }) })));
    const stored = await getDoc(doc(lena(), key));
    expect(stored.get("snapshot.state.cards")).toEqual({});
    // the next, valid write still goes through: the refusal left nothing half done
    await assertSucceeds(updateDoc(doc(lena(), key), { snapshot: snapshotData("pubpack", { eventCount: 2 }, { eventCount: 2 }), updatedAt: serverTimestamp() }));
  });

  it("in a batch, one refused state write refuses the whole batch and nothing is written", async () => {
    const batch = writeBatch(lena());
    batch.set(doc(lena(), "users/lena/notes/keep-me"), noteData());
    const cards = Object.fromEntries(Array.from({ length: 5001 }, (_, i) => [`k${i}`, { a: 1 }]));
    batch.set(doc(lena(), key), stateData({ snapshot: snapshotData("pubpack", {}, { cards }) }));
    await assertFails(batch.commit());
    expect((await getDoc(doc(lena(), "users/lena/notes/keep-me"))).exists()).toBe(false);
  });
});

describe("a guest's own personal workspace is its only other write, and usageByUser is not part of it", () => {
  const usage = (db: ReturnType<typeof guest>, uid: string, wid: string) =>
    setDoc(doc(db, `workspaces/${wid}/usageByUser/${uid}_202611`), { uid, month: "202611", deviceCalls: 1, cloudCalls: 0, costEstMicros: 0, updatedAt: serverTimestamp() });

  async function bootstrapGuest() {
    const batch = writeBatch(guest());
    batch.set(doc(guest(), "workspaces", "p_gus"), wsData({ ownerUid: "gus", type: "personal", name: "Personal" }));
    batch.set(doc(guest(), "workspaces", "p_gus", "members", "gus"), memberData("owner", { uid: "gus" }));
    await assertSucceeds(batch.commit());
  }

  it("a guest owner of p_gus cannot write usageByUser; a signed-in member can", async () => {
    await bootstrapGuest();
    await assertFails(usage(guest(), "gus", "p_gus"));
    await assertSucceeds(usage(dbFor("owner"), "olive", W));
  });

  it("a guest can still read everything the app reads for it", async () => {
    await bootstrapGuest();
    // the workspace, its own member document, "my workspaces" (the collection-group query by uid), and its own empty users/{uid} collections
    expect((await getDoc(doc(guest(), "workspaces/p_gus"))).exists()).toBe(true);
    expect((await getDoc(doc(guest(), "workspaces/p_gus/members/gus"))).get("role")).toBe("owner");
    const mine = await getDocs(query(collectionGroup(guest(), "members"), where("uid", "==", "gus")));
    expect(mine.size).toBe(1);
    for (const sub of ["events", "state", "notes", "usage", "devices"]) await assertSucceeds(getDocs(collection(guest(), "users", "gus", sub)));
    // records are for signed-in accounts only (a guest's work stays on the device), so the app never reads them for a guest
    await assertFails(getDocs(collection(guest(), "users", "gus", "records")));
    await assertSucceeds(getDoc(doc(guest(), "users/gus")));
  });

  it("and cannot read another person's or a group's data", async () => {
    await bootstrapGuest();
    await assertFails(getDocs(collection(guest(), "users", "lena", "events")));
    await assertFails(getDoc(doc(guest(), `workspaces/${W}`)));
  });
});
