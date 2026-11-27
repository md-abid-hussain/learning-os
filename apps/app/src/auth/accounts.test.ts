import Dexie from "dexie";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LearningOsDB } from "@/data/db";
import { BASE_DB, activeDbName, dbNameFor, dbNameForUid, deviceOwner, setDeviceOwner } from "@/data/device";
import { learnerStorage } from "@/features/study/lib/store";
import { personalWorkspaceId, stateDocId } from "@learning-os/schema";
import { sampleIds } from "@/data/seed";
import { ensureAccountToken, guestHasWork, guestWorkKeys, moveGuestWorkKeys, reconcileDevice, takeJustCopied } from "./accounts";

const event = (packId: string, id: string) => ({ id, ts: 1, device: "d", packId, conceptId: "c", type: "explained", v: 1 }) as never;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe("reconcileDevice", () => {
  it("lets the first person on a device claim the open database", async () => {
    const db = new LearningOsDB("t-claim");
    expect(await reconcileDevice({ uid: "g1", isAnonymous: true }, db)).toEqual({ change: "none" });
    expect(deviceOwner()).toEqual({ uid: "g1", guest: true });
    await db.delete();
  });

  it("keeps everything when a guest becomes an account by linking (same uid)", async () => {
    const db = new LearningOsDB("t-link");
    setDeviceOwner({ uid: "u1", guest: true });
    await db.courses.put({ id: "c", title: "Course", tone: "device", unitIndex: 1, unitCount: 1, unitTitle: "U", cardsDue: 0, weakConcepts: [], updatedAt: 1 });
    expect(await reconcileDevice({ uid: "u1", isAnonymous: false }, db)).toEqual({ change: "none" });
    expect(deviceOwner()).toEqual({ uid: "u1", guest: false });
    expect(await db.courses.count()).toBe(1);
    await db.delete();
  });

  it("a guest who opens an email link for an address with no account yet (a brand-new uid) keeps their work, and no uid is linked", async () => {
    const guestName = "t-guest-db-new";
    const guest = new LearningOsDB(guestName);
    setDeviceOwner({ uid: "g9", guest: true }, guestName);
    await guest.notes.put({ id: "n9", source: "highlight", text: "", quote: "kept", createdAt: 1, updatedAt: 1 });
    // What the email-link sign-in ends in: a different, non-anonymous uid, with the keep-my-work answer already given.
    const result = await reconcileDevice({ uid: "fresh-acct", isAnonymous: false }, guest, { moveGuestWork: true });
    expect(result).toEqual({ change: "switched", copied: true });
    const account = new LearningOsDB(dbNameFor("fresh-acct"));
    expect((await account.notes.get("n9"))?.quote).toBe("kept");
    expect(await Dexie.exists(guestName)).toBe(false);
    await account.delete();
    await learnerStorage("fresh-acct").db.delete();
  });

  it("brings a guest's work into the account they sign in to, then deletes the guest's copy", async () => {
    const guestName = "t-guest-db";
    const guest = new LearningOsDB(guestName);
    setDeviceOwner({ uid: "g2", guest: true }, guestName);
    await guest.courses.put({ id: "c", title: "Mine", tone: "device", unitIndex: 1, unitCount: 1, unitTitle: "U", cardsDue: 0, weakConcepts: [], updatedAt: 1 });
    await guest.packs.put({ id: "pk", courseId: "c", unitIndex: 1, title: "P", pack: {}, updatedAt: 1 });
    await guest.sources.put({ id: "s", kind: "note", title: "N", keyTerms: [], passageCount: 0, status: "ready", createdAt: 1 });
    await guest.notes.put({ id: "n", source: "highlight", text: "", quote: "my highlight", createdAt: 1, updatedAt: 1 });
    await learnerStorage("g2").events.append([event(stateDocId(personalWorkspaceId("g2"), "pk"), "e1")]);

    const result = await reconcileDevice({ uid: "acct", isAnonymous: false }, guest);
    expect(result).toEqual({ change: "switched", copied: true });
    expect(takeJustCopied()).toBe(true);
    expect(takeJustCopied()).toBe(false);

    const account = new LearningOsDB(dbNameFor("acct"));
    expect((await account.courses.get("c"))?.title).toBe("Mine");
    expect(await account.packs.count()).toBe(1);
    expect(await account.sources.count()).toBe(1);
    expect((await account.notes.get("n"))?.quote).toBe("my highlight");
    const moved = await learnerStorage("acct").events.readAll(stateDocId(personalWorkspaceId("acct"), "pk"));
    expect(moved).toHaveLength(1);
    expect(moved[0]!.packId).toBe(stateDocId(personalWorkspaceId("acct"), "pk"));
    expect(deviceOwner()).toEqual({ uid: "acct", guest: false });
    expect(await Dexie.exists(guestName)).toBe(false);
    await account.delete();
    await learnerStorage("acct").db.delete();
  });

  it("gives a different person their own empty database and deletes a guest's work they replace", async () => {
    const name = "t-other-db";
    const prior = new LearningOsDB(name);
    setDeviceOwner({ uid: "g3", guest: true }, name);
    await prior.courses.put({ id: "c", title: "Private", tone: "device", unitIndex: 1, unitCount: 1, unitTitle: "U", cardsDue: 0, weakConcepts: [], updatedAt: 1 });
    const result = await reconcileDevice({ uid: "g4", isAnonymous: true }, prior);
    expect(result).toEqual({ change: "switched", copied: false });
    expect(await Dexie.exists(name)).toBe(false);
    expect(await Dexie.exists(dbNameFor("g4"))).toBe(false);
    expect(deviceOwner()).toEqual({ uid: "g4", guest: true });
  });

  it("does not delete an account's database when someone else signs in; it stays for them", async () => {
    const name = dbNameFor("acctA");
    const a = new LearningOsDB(name);
    setDeviceOwner({ uid: "acctA", guest: false }, name);
    await a.courses.put({ id: "c", title: "A's", tone: "device", unitIndex: 1, unitCount: 1, unitTitle: "U", cardsDue: 0, weakConcepts: [], updatedAt: 1 });
    const result = await reconcileDevice({ uid: "guestB", isAnonymous: true }, a);
    expect(result).toEqual({ change: "switched", copied: false });
    expect(await Dexie.exists(name)).toBe(true);
    const again = new LearningOsDB(name);
    expect(await again.courses.count()).toBe(1);
    await again.delete();
  });

  it("finds a returning person's own database again, even when they first used the plain one", async () => {
    const first = new LearningOsDB(BASE_DB);
    // g1 claims the plain database, links to an account (same uid), and then someone else (a new guest) takes over.
    await reconcileDevice({ uid: "g1", isAnonymous: true }, first);
    await reconcileDevice({ uid: "g1", isAnonymous: false }, first);
    await first.courses.put({ id: "c", title: "Mine", tone: "device", unitIndex: 1, unitCount: 1, unitTitle: "U", cardsDue: 0, weakConcepts: [], updatedAt: 1 });
    expect((await reconcileDevice({ uid: "g2", isAnonymous: true }, first)).change).toBe("switched");
    expect(activeDbName()).toBe(dbNameFor("g2"));
    const guest = new LearningOsDB(activeDbName());
    // g1 signs back in: their database is the plain one, not a new empty one.
    await reconcileDevice({ uid: "g1", isAnonymous: false }, guest);
    expect(activeDbName()).toBe(BASE_DB);
    const back = new LearningOsDB(BASE_DB);
    expect((await back.courses.get("c"))?.title).toBe("Mine");
    await back.delete();
  });
});

describe("removing a person's data from this device", () => {
  it("removes their databases, test attempts and the keys that name them, and nobody else's", async () => {
    const { removeDeviceData } = await import("./accounts");
    const { getExamStore, setExamStore, MemoryExamStore, newAttempt } = await import("@/features/classroom/exam/local");
    setExamStore(new MemoryExamStore());
    setDeviceOwner({ uid: "u1", guest: false }, dbNameFor("u1"));
    const mine = new LearningOsDB(dbNameFor("u1"));
    await mine.courses.put({ id: "c", title: "Mine", tone: "device", unitIndex: 1, unitCount: 1, unitTitle: "U", cardsDue: 0, weakConcepts: [], updatedAt: 1 });
    const workspace = new LearningOsDB(`${dbNameFor("u1")}-w-team`);
    await workspace.courses.put({ id: "w", title: "Team", tone: "device", unitIndex: 1, unitCount: 1, unitTitle: "U", cardsDue: 0, weakConcepts: [], updatedAt: 1 });
    workspace.close();
    const theirs = new LearningOsDB(dbNameFor("u2"));
    await theirs.courses.put({ id: "t", title: "Theirs", tone: "device", unitIndex: 1, unitCount: 1, unitTitle: "U", cardsDue: 0, weakConcepts: [], updatedAt: 1 });
    theirs.close();
    await learnerStorage("u1").events.append([event(stateDocId(personalWorkspaceId("u1"), "p"), "e1")]);
    await getExamStore().putAttempt(newAttempt("w", "t", "u1", 1));
    await getExamStore().putAttempt(newAttempt("w", "t", "u2", 1));
    localStorage.setItem("learningOs.ink.v2.u1.p.q", "strokes");
    localStorage.setItem("learningOs.ink.v2.u2.p.q", "theirs");
    localStorage.setItem("los.classpack.u1.p", '["c"]');
    localStorage.setItem("los.theme", "dark");

    await removeDeviceData("u1", mine);

    const names = (await Dexie.getDatabaseNames());
    expect(names).not.toContain(dbNameFor("u1"));
    expect(names).not.toContain(`${dbNameFor("u1")}-w-team`);
    expect(names).not.toContain("learning-os-learner-u1");
    expect(names).toContain(dbNameFor("u2"));
    expect(await getExamStore().getAttempt("w", "t", "u1")).toBeNull();
    expect(await getExamStore().getAttempt("w", "t", "u2")).not.toBeNull();
    expect(localStorage.getItem("learningOs.ink.v2.u1.p.q")).toBeNull();
    expect(localStorage.getItem("los.classpack.u1.p")).toBeNull();
    expect(localStorage.getItem("learningOs.ink.v2.u2.p.q")).toBe("theirs");
    expect(localStorage.getItem("los.theme")).toBe("dark");
    expect(deviceOwner()).toBeNull();
    setExamStore(null);
    await Dexie.delete(dbNameFor("u2"));
  });

  it("drops drawings, drafts and levels kept before they were per person, and keeps test drawings and today's keys", async () => {
    const { purgeLegacyPersonalKeys } = await import("./accounts");
    localStorage.setItem("learningOs.ink.v1.pack.q", "old");
    localStorage.setItem("learningOs.ink.v1.teachback.pack.c", "old");
    localStorage.setItem("learningOs.teachback.v1.pack.c", "old");
    localStorage.setItem("los.readerLevel", "deep");
    localStorage.setItem("learningOs.ink.v1.test.w~t~u1.q", "kept");
    localStorage.setItem("learningOs.ink.v2.u1.pack.q", "kept");
    purgeLegacyPersonalKeys();
    expect(Object.keys(localStorage).sort()).toEqual(["learningOs.ink.v1.test.w~t~u1.q", "learningOs.ink.v2.u1.pack.q"]);
  });
});

describe("removing the first person's data (the plain database name)", () => {
  it("never touches anyone else's databases, whose names start with the plain name", async () => {
    const { removeDeviceData } = await import("./accounts");
    setDeviceOwner({ uid: "first", guest: false });
    const mine = new LearningOsDB(BASE_DB);
    await mine.courses.put({ id: "c", title: "Mine", tone: "device", unitIndex: 1, unitCount: 1, unitTitle: "U", cardsDue: 0, weakConcepts: [], updatedAt: 1 });
    const other = new LearningOsDB(dbNameFor("second"));
    await other.courses.put({ id: "o", title: "Other", tone: "device", unitIndex: 1, unitCount: 1, unitTitle: "U", cardsDue: 0, weakConcepts: [], updatedAt: 1 });
    other.close();
    const otherAudio = new LearningOsDB(`${dbNameFor("second")}-w-team`);
    await otherAudio.courses.put({ id: "w", title: "W", tone: "device", unitIndex: 1, unitCount: 1, unitTitle: "U", cardsDue: 0, weakConcepts: [], updatedAt: 1 });
    otherAudio.close();
    await removeDeviceData("first", mine);
    const names = await Dexie.getDatabaseNames();
    expect(names).not.toContain(BASE_DB);
    expect(names).toContain(dbNameFor("second"));
    expect(names).toContain(`${dbNameFor("second")}-w-team`);
    await Dexie.delete(dbNameFor("second"));
    await Dexie.delete(`${dbNameFor("second")}-w-team`);
  });
});

describe("what removing would lose for good", () => {
  it("is nothing for Personal work only; group-workspace rows and unsent test answers block it", async () => {
    const { whatWouldBeLost } = await import("./accounts");
    const { setExamStore, MemoryExamStore, newAttempt, getExamStore } = await import("@/features/classroom/exam/local");
    setExamStore(new MemoryExamStore());
    setDeviceOwner({ uid: "u9", guest: false }, dbNameFor("u9"));
    expect(await whatWouldBeLost("u9")).toBeNull();
    await getExamStore().putAttempt(newAttempt("w", "t", "u9", 1));
    expect(await whatWouldBeLost("u9")).toBe("unsent-test");
    setExamStore(new MemoryExamStore());
    const ws = new LearningOsDB(`${dbNameFor("u9")}-w-team`);
    await ws.courses.put({ id: "w", title: "W", tone: "device", unitIndex: 1, unitCount: 1, unitTitle: "U", cardsDue: 0, weakConcepts: [], updatedAt: 1 });
    ws.close();
    expect(await whatWouldBeLost("u9")).toBe("group-work");
    await Dexie.delete(`${dbNameFor("u9")}-w-team`);
    // A note made while in a group workspace stays on this device too.
    const ws2 = new LearningOsDB(`${dbNameFor("u9")}-w-team`);
    await ws2.notes.put({ id: "n", source: "typed", text: "mine", createdAt: 1, updatedAt: 1 });
    ws2.close();
    expect(await whatWouldBeLost("u9")).toBe("group-work");
    await Dexie.delete(`${dbNameFor("u9")}-w-team`);
    setExamStore(null);
  });

  it("removes a person's test drawings and remembered workspace names too", async () => {
    const { removeDeviceData } = await import("./accounts");
    setDeviceOwner({ uid: "u7", guest: false }, dbNameFor("u7"));
    localStorage.setItem("learningOs.ink.v1.test.w~t~u7.q", "strokes");
    localStorage.setItem("learning-os:workspace:u7", "{}");
    localStorage.setItem("learning-os:workspace:u8", "{}");
    await removeDeviceData("u7");
    expect(localStorage.getItem("learningOs.ink.v1.test.w~t~u7.q")).toBeNull();
    expect(localStorage.getItem("learning-os:workspace:u7")).toBeNull();
    expect(localStorage.getItem("learning-os:workspace:u8")).toBe("{}");
  });
});

describe("bringing a guest's work into an account that already has some (MD-416)", () => {
  it("keepRow: always one of the two; a dated row keeps the newer (the account's on a tie); an undated one keeps the account's", async () => {
    const fc = (await import("fast-check")).default;
    const { keepRow } = await import("./accounts");
    const row = fc.record({ updatedAt: fc.option(fc.integer({ min: 0, max: 1e9 }), { nil: undefined }), v: fc.string() });
    fc.assert(
      fc.property(fc.constantFrom("kv", "courses", "packs", "threads", "sources", "passages", "sourceTexts", "messages"), fc.option(row, { nil: undefined }), row, (table, existing, incoming) => {
        const kept = keepRow(table, existing, incoming);
        if (existing === undefined) return kept === incoming;
        expect([existing, incoming]).toContain(kept);
        if (!["kv", "courses", "packs", "threads"].includes(table)) return kept === existing;
        const a = existing.updatedAt ?? -Infinity;
        const b = incoming.updatedAt ?? -Infinity;
        // Never keeps the older one; a tie keeps what the account had.
        return b > a ? kept === incoming : kept === existing;
      }),
    );
  });

  it("merging is idempotent: bringing the same work in twice gives the same database", async () => {
    const fc = (await import("fast-check")).default;
    const { keepRow } = await import("./accounts");
    fc.assert(
      fc.property(fc.integer(), fc.integer(), (x, y) => {
        const a = { updatedAt: x };
        const b = { updatedAt: y };
        const once = keepRow("courses", a, b);
        return keepRow("courses", once, b) === once;
      }),
    );
  });

  it("does not overwrite the account's newer rows, adds what it lacks, and keeps its own undated rows", async () => {
    const { copyWork } = await import("./accounts");
    const guest = new LearningOsDB("t-merge-guest");
    const acct = new LearningOsDB("t-merge-acct");
    const course = (id: string, title: string, updatedAt: number) => ({ id, title, tone: "device" as const, unitIndex: 1, unitCount: 1, unitTitle: "U", cardsDue: 0, weakConcepts: [], updatedAt });
    await acct.courses.bulkPut([course("same-newer-in-account", "account", 20), course("same-newer-in-guest", "account", 10)]);
    await guest.courses.bulkPut([course("same-newer-in-account", "guest", 10), course("same-newer-in-guest", "guest", 20), course("guest-only", "guest", 5)]);
    await acct.sources.put({ id: "s1", kind: "note", title: "account's", keyTerms: [], passageCount: 0, status: "ready", createdAt: 1 });
    await guest.sources.bulkPut([{ id: "s1", kind: "note", title: "guest's", keyTerms: [], passageCount: 0, status: "ready", createdAt: 2 }, { id: "s2", kind: "note", title: "guest only", keyTerms: [], passageCount: 0, status: "ready", createdAt: 2 }]);
    await guest.kv.put({ key: "seed.sample.v1", value: true, updatedAt: 1 });
    await copyWork(guest, acct);
    expect((await acct.courses.get("same-newer-in-account"))?.title).toBe("account");
    expect((await acct.courses.get("same-newer-in-guest"))?.title).toBe("guest");
    expect((await acct.courses.get("guest-only"))?.title).toBe("guest");
    expect((await acct.sources.get("s1"))?.title).toBe("account's");
    expect((await acct.sources.get("s2"))?.title).toBe("guest only");
    expect(await acct.kv.get("seed.sample.v1")).toBeTruthy();
    // A retry changes nothing.
    await copyWork(guest, acct);
    expect((await acct.courses.get("same-newer-in-account"))?.title).toBe("account");
    await guest.delete();
    await acct.delete();
  });

  it("a failed copy leaves the guest's database, its owner record and its work as they were", async () => {
    const { reconcileDevice } = await import("./accounts");
    setDeviceOwner({ uid: "guestx", guest: true });
    const db = new LearningOsDB("t-fail-guest");
    await db.courses.put({ id: "c", title: "Guest work", tone: "device", unitIndex: 1, unitCount: 1, unitTitle: "U", cardsDue: 0, weakConcepts: [], updatedAt: 1 });
    // The database fails while the work is being read (a full disk, a closed connection).
    const failing = new Proxy(db, { get: (t, k) => (k === "packs" ? { toCollection: () => ({ primaryKeys: async () => Promise.reject(new Error("disk full")) }) } : Reflect.get(t, k)) });
    await expect(reconcileDevice({ uid: "acct", isAnonymous: false }, failing)).rejects.toThrow("disk full");
    expect(deviceOwner()).toEqual({ uid: "guestx", guest: true });
    expect((await db.courses.get("c"))?.title).toBe("Guest work");
    await db.delete();
    await Dexie.delete(dbNameFor("acct"));
  });
});

describe("No to bringing a guest's work (MD-416)", () => {
  it("leaves the guest's work untouched, gives the account its own database, and Remove my data removes the guest's work too", async () => {
    const { reconcileDevice, removeDeviceData, leftGuestsOf } = await import("./accounts");
    setDeviceOwner({ uid: "gst", guest: true }, dbNameFor("gst"));
    const guestDb = new LearningOsDB(dbNameFor("gst"));
    await guestDb.courses.put({ id: "g", title: "Guest", tone: "device", unitIndex: 1, unitCount: 1, unitTitle: "U", cardsDue: 0, weakConcepts: [], updatedAt: 1 });
    const r = await reconcileDevice({ uid: "acc", isAnonymous: false }, guestDb, { moveGuestWork: false });
    expect(r).toEqual({ change: "switched", copied: false });
    expect(deviceOwner()).toEqual({ uid: "acc", guest: false });
    expect((await guestDb.courses.get("g"))?.title).toBe("Guest");
    expect((await Dexie.getDatabaseNames())).not.toContain(dbNameFor("acc"));
    expect(leftGuestsOf("acc")).toEqual(["gst"]);
    guestDb.close();
    await removeDeviceData("acc");
    expect(await Dexie.getDatabaseNames()).not.toContain(dbNameFor("gst"));
    expect(leftGuestsOf("acc")).toEqual([]);
  });

  it("a second No adds to the list instead of replacing the first left guest", async () => {
    const { reconcileDevice, leftGuestsOf } = await import("./accounts");
    for (const g of ["g1", "g2"]) {
      setDeviceOwner({ uid: g, guest: true }, dbNameFor(g));
      const db = new LearningOsDB(dbNameFor(g));
      await reconcileDevice({ uid: "acc2", isAnonymous: false }, db, { moveGuestWork: false });
      db.close();
    }
    expect(leftGuestsOf("acc2")).toEqual(["g1", "g2"]);
    await Dexie.delete(dbNameFor("g1"));
    await Dexie.delete(dbNameFor("g2"));
  });

  it("a person claiming the plain database after a No never takes over the left guest's work", async () => {
    const { reconcileDevice } = await import("./accounts");
    // G1 was the first person on the device: the plain name. They signed in to an account and said No.
    setDeviceOwner({ uid: "g1p", guest: true });
    const plain = new LearningOsDB(BASE_DB);
    await plain.courses.put({ id: "g", title: "G1 work", tone: "device", unitIndex: 1, unitCount: 1, unitTitle: "U", cardsDue: 0, weakConcepts: [], updatedAt: 1 });
    await reconcileDevice({ uid: "acct-a", isAnonymous: false }, plain, { moveGuestWork: false });
    // The device owner is cleared later ("Remove my data" of someone else); a new guest opens the plain database.
    setDeviceOwner(null);
    const r = await reconcileDevice({ uid: "g3", isAnonymous: true }, plain);
    expect(r.change).toBe("switched");
    expect(deviceOwner()).toEqual({ uid: "g3", guest: true });
    expect(dbNameForUid("g3")).not.toBe(BASE_DB);
    expect((await plain.courses.get("g"))?.title).toBe("G1 work");
    plain.close();
    await Dexie.delete(BASE_DB);
  });

  it("a left guest's unsent test answers also block removal", async () => {
    const { whatWouldBeLost, reconcileDevice } = await import("./accounts");
    const { setExamStore, MemoryExamStore, newAttempt, getExamStore } = await import("@/features/classroom/exam/local");
    setExamStore(new MemoryExamStore());
    setDeviceOwner({ uid: "lg1", guest: true }, dbNameFor("lg1"));
    const db = new LearningOsDB(dbNameFor("lg1"));
    await reconcileDevice({ uid: "lgacct", isAnonymous: false }, db, { moveGuestWork: false });
    db.close();
    expect(await whatWouldBeLost("lgacct")).toBeNull();
    await getExamStore().putAttempt(newAttempt("w", "t", "lg1", 1));
    expect(await whatWouldBeLost("lgacct")).toBe("unsent-test");
    setExamStore(null);
    await Dexie.delete(dbNameFor("lg1"));
  });
});

describe("ensureAccountToken", () => {
  const user = (isAnonymous: boolean, signInProvider: string | null, fail = false) => {
    const getIdToken = vi.fn(async () => "t");
    return { isAnonymous, getIdToken, getIdTokenResult: vi.fn(async () => { if (fail) throw new Error("offline"); return { signInProvider }; }) };
  };
  it("replaces a token that still says anonymous once the user is an account", async () => {
    const u = user(false, "anonymous");
    await ensureAccountToken(u);
    expect(u.getIdToken).toHaveBeenCalledWith(true);
  });
  it("leaves a matching token alone, and does nothing for a guest", async () => {
    const a = user(false, "google.com");
    await ensureAccountToken(a);
    const g = user(true, "anonymous");
    await ensureAccountToken(g);
    expect(a.getIdToken).not.toHaveBeenCalled();
    expect(g.getIdTokenResult).not.toHaveBeenCalled();
  });
  it("does not throw when the token cannot be read", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await expect(ensureAccountToken(user(false, "anonymous", true))).resolves.toBe(false); // not ready: the caller asks again
    warn.mockRestore();
  });
  it("says the token is ready when it matches, after a refresh, and for a guest", async () => {
    expect(await ensureAccountToken(user(false, "google.com"))).toBe(true);
    expect(await ensureAccountToken(user(false, "anonymous"))).toBe(true);
    expect(await ensureAccountToken(user(true, "anonymous"))).toBe(true);
  });
  it("is still not ready when the refresh itself fails, and ready on the next try", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const u = user(false, "anonymous");
    u.getIdToken.mockRejectedValueOnce(new Error("offline"));
    expect(await ensureAccountToken(u)).toBe(false);
    expect(await ensureAccountToken(u)).toBe(true);
    warn.mockRestore();
  });
});

describe("whether a guest has anything to bring", () => {
  const sampleCourse = () => ({ id: [...sampleIds().courses][0]!, title: "Sample", tone: "device", unitIndex: 1, unitCount: 1, unitTitle: "U", cardsDue: 0, weakConcepts: [], updatedAt: 1 });

  it("is nothing for a guest who only has the bundled samples and the seed marker", async () => {
    const db = new LearningOsDB("t-guest-empty");
    await db.courses.put(sampleCourse() as never);
    await db.kv.put({ key: "seed.packs.v1", value: true, updatedAt: 1 } as never);
    expect(await guestHasWork(db, "g-empty")).toBe(false);
    await db.delete();
  });

  it("is something when the guest made a course, note, source, setting or study history", async () => {
    const db = new LearningOsDB("t-guest-work");
    await db.courses.put({ ...sampleCourse(), id: "my-own-course" } as never);
    expect(await guestHasWork(db, "g-work")).toBe(true);
    await db.courses.clear();
    await db.notes.put({ id: "n", source: "highlight", text: "", quote: "mine", createdAt: 1, updatedAt: 1 });
    expect(await guestHasWork(db, "g-work")).toBe(true);
    await db.notes.clear();
    await db.kv.put({ key: "some.setting", value: 1, updatedAt: 1 } as never);
    expect(await guestHasWork(db, "g-work")).toBe(true);
    await db.kv.clear();
    expect(await guestHasWork(db, "g-work")).toBe(false);
    await learnerStorage("g-work").events.append([event(stateDocId(personalWorkspaceId("g-work"), "pk"), "e-hist")]);
    expect(await guestHasWork(db, "g-work")).toBe(true);
    await db.delete();
    await learnerStorage("g-work").db.delete();
  });

  it("says yes when it cannot tell, so nothing is skipped by mistake", async () => {
    const db = new LearningOsDB("t-guest-closed");
    await db.open();
    db.close();
    expect(await guestHasWork(db, "g-closed")).toBe(true);
    await db.delete();
  });
});

describe("a guest whose only work is outside the main tables", () => {
  it("counts a build, a running job, a saved audio overview and a teach-back draft or drawing", async () => {
    const db = new LearningOsDB("t-guest-out");
    await db.courses.put({ id: [...sampleIds().courses][0]!, title: "Sample", tone: "device", unitIndex: 1, unitCount: 1, unitTitle: "U", cardsDue: 0, weakConcepts: [], updatedAt: 1 } as never);
    await db.kv.put({ key: "seed.packs.v1", value: true, updatedAt: 1 } as never);
    localStorage.clear();
    expect(await guestHasWork(db, "g-out")).toBe(false);

    await db.jobs.put({ id: "j1", state: "running", kind: "x", parentId: null, updatedAt: 1 } as never);
    expect(await guestHasWork(db, "g-out")).toBe(true);
    await db.jobs.put({ id: "j1", state: "done", kind: "x", parentId: null, updatedAt: 1 } as never);
    expect(await guestHasWork(db, "g-out")).toBe(false); // a finished job is not work in progress

    await db.builds.put({ buildId: "b1" } as never);
    expect(await guestHasWork(db, "g-out")).toBe(true);
    await db.builds.clear();

    localStorage.setItem("learningOs.teachback.v2.g-out.pk.c1", "my draft");
    expect(guestWorkKeys("g-out")).toEqual(["learningOs.teachback.v2.g-out.pk.c1"]);
    expect(await guestHasWork(db, "g-out")).toBe(true);
    localStorage.clear();
    localStorage.setItem("los.readerLevel.g-out.level", "deep"); // a preference, not work
    expect(await guestHasWork(db, "g-out")).toBe(false);

    const audio = new Dexie(`${db.name}-audio`);
    audio.version(1).stores({ lessons: "key", files: "key" });
    await audio.table("lessons").put({ key: "k1" });
    audio.close();
    expect(await guestHasWork(db, "g-out")).toBe(true);
    await Dexie.delete(`${db.name}-audio`);
    await db.delete();
    localStorage.clear();
  });

  const drawing = (...ids: number[]) => JSON.stringify({ v: 1, width: 100, height: 50, strokes: ids.map((id) => ({ id, points: [{ x: id, y: id, p: 0.5 }] })) });

  it("moves drafts, drawings and a test attempt's drawings to the account's keys", () => {
    localStorage.clear();
    localStorage.setItem("learningOs.ink.v2.g-mv.pk.q1", drawing(1));
    localStorage.setItem("learningOs.teachback.v2.g-mv.pk.c1", "guest draft");
    localStorage.setItem("learningOs.ink.v1.test.t1~g-mv.q9", drawing(1, 2));
    expect(guestWorkKeys("g-mv")).toHaveLength(3);
    expect(moveGuestWorkKeys("g-mv", "acct-mv")).toBe(3);
    expect(localStorage.getItem("learningOs.ink.v2.acct-mv.pk.q1")).toBe(drawing(1));
    expect(localStorage.getItem("learningOs.teachback.v2.acct-mv.pk.c1")).toBe("guest draft");
    expect(localStorage.getItem("learningOs.ink.v1.test.t1~acct-mv.q9")).toBe(drawing(1, 2));
    expect(guestWorkKeys("g-mv")).toEqual([]);
    localStorage.clear();
  });

  it("when the account has a draft or drawing under the same key, keeps both: the strokes of both, the texts of both", () => {
    localStorage.clear();
    localStorage.setItem("learningOs.ink.v2.g-mv.pk.q2", drawing(1, 2));
    localStorage.setItem("learningOs.ink.v2.acct-mv.pk.q2", drawing(1, 5));
    localStorage.setItem("learningOs.teachback.v2.g-mv.pk.c2", "from the guest");
    localStorage.setItem("learningOs.teachback.v2.acct-mv.pk.c2", "from the account");
    localStorage.setItem("learningOs.teachback.v2.g-mv.pk.c3", "same");
    localStorage.setItem("learningOs.teachback.v2.acct-mv.pk.c3", "same");
    moveGuestWorkKeys("g-mv", "acct-mv");
    const merged = JSON.parse(localStorage.getItem("learningOs.ink.v2.acct-mv.pk.q2")!) as { strokes: { id: number }[] };
    expect(merged.strokes).toHaveLength(4);
    expect(new Set(merged.strokes.map((x) => x.id)).size).toBe(4); // no two strokes share an id
    expect(localStorage.getItem("learningOs.teachback.v2.acct-mv.pk.c2")).toBe("from the account\n\nfrom the guest");
    expect(localStorage.getItem("learningOs.teachback.v2.acct-mv.pk.c3")).toBe("same");
    expect(guestWorkKeys("g-mv")).toEqual([]);
    localStorage.clear();
  });
});

describe("a full storage while moving drafts", () => {
  it("keeps the guest's key when it cannot be written, and still moves the others", () => {
    localStorage.clear();
    localStorage.setItem("learningOs.teachback.v2.g-full.pk.c1", "one");
    localStorage.setItem("learningOs.teachback.v2.g-full.pk.c2", "two");
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k: string, v: string) {
      if (k.endsWith("acct-full.pk.c1")) throw new DOMException("full", "QuotaExceededError");
      return original.call(this, k, v);
    };
    try {
      expect(moveGuestWorkKeys("g-full", "acct-full")).toBe(1);
    } finally {
      Storage.prototype.setItem = original;
    }
    expect(localStorage.getItem("learningOs.teachback.v2.g-full.pk.c1")).toBe("one"); // not lost
    expect(localStorage.getItem("learningOs.teachback.v2.acct-full.pk.c2")).toBe("two");
    localStorage.clear();
  });
});

describe("Yes also brings the guest's saved audio and drafts", () => {
  async function guestWithAudio(guestName: string, guestUid: string) {
    const guest = new LearningOsDB(guestName);
    setDeviceOwner({ uid: guestUid, guest: true }, guestName);
    await guest.notes.put({ id: `n-${guestUid}`, source: "highlight", text: "", quote: "kept", createdAt: 1, updatedAt: 1 });
    const audio = new Dexie(`${guestName}-audio`);
    audio.version(1).stores({ lessons: "key, [workspaceId+packId]", files: "key" });
    await audio.table("lessons").put({ key: "w~p~guest", workspaceId: "w", packId: "p", lessonId: "guest" });
    await audio.table("files").put({ key: "w~p~guest", file: new Uint8Array([9]) });
    audio.close();
    return guest;
  }

  it("copies into an account audio database that already exists, keeping what it holds", async () => {
    localStorage.clear();
    const guest = await guestWithAudio("t-guest-yes2", "g-yes2");
    const own = new Dexie(`${dbNameFor("acct-yes2")}-audio`);
    own.version(1).stores({ lessons: "key, [workspaceId+packId]", files: "key" });
    await own.table("lessons").put({ key: "w~p~own", workspaceId: "w", packId: "p", lessonId: "own" });
    own.close();
    await reconcileDevice({ uid: "acct-yes2", isAnonymous: false }, guest);
    const target = new Dexie(`${dbNameFor("acct-yes2")}-audio`);
    await target.open();
    expect((await target.table("lessons").toArray()).map((r) => r.lessonId).sort()).toEqual(["guest", "own"]);
    target.close();
    await Dexie.delete(`${dbNameFor("acct-yes2")}-audio`);
    await new LearningOsDB(dbNameFor("acct-yes2")).delete();
    await learnerStorage("acct-yes2").db.delete();
  });

  it("a copy that fails leaves the guest's work where it is, and the retry completes it", async () => {
    localStorage.clear();
    const guest = await guestWithAudio("t-guest-yes3", "g-yes3");
    localStorage.setItem("learningOs.teachback.v2.g-yes3.pk.c1", "draft");
    const original = IDBObjectStore.prototype.put;
    let fail = true;
    IDBObjectStore.prototype.put = function (...args: Parameters<typeof original>) {
      if (fail && this.transaction?.db.name === `${dbNameFor("acct-yes3")}-audio`) throw new DOMException("disk full", "QuotaExceededError");
      return original.apply(this, args);
    };
    try {
      await expect(reconcileDevice({ uid: "acct-yes3", isAnonymous: false }, guest)).rejects.toBeDefined();
      // Nothing of the guest's is gone: the audio, the draft, the notes, the owner.
      expect((await indexedDB.databases()).map((d) => d.name)).toContain("t-guest-yes3-audio");
      expect(localStorage.getItem("learningOs.teachback.v2.g-yes3.pk.c1")).toBe("draft");
      expect(deviceOwner()).toEqual({ uid: "g-yes3", guest: true });
      expect(await guest.notes.count()).toBe(1);
      fail = false;
      const result = await reconcileDevice({ uid: "acct-yes3", isAnonymous: false }, guest);
      expect(result).toEqual({ change: "switched", copied: true });
      const target = new Dexie(`${dbNameFor("acct-yes3")}-audio`);
      await target.open();
      expect(await target.table("lessons").count()).toBe(1);
      target.close();
      expect(localStorage.getItem("learningOs.teachback.v2.acct-yes3.pk.c1")).toBe("draft");
    } finally {
      IDBObjectStore.prototype.put = original;
      await Dexie.delete(`${dbNameFor("acct-yes3")}-audio`);
      await new LearningOsDB(dbNameFor("acct-yes3")).delete();
      await learnerStorage("acct-yes3").db.delete();
    }
  });

  it("copies the audio overview and re-files the draft under the account", async () => {
    localStorage.clear();
    const guestName = "t-guest-yes";
    const guest = new LearningOsDB(guestName);
    setDeviceOwner({ uid: "g-yes", guest: true }, guestName);
    await guest.notes.put({ id: "n-yes", source: "highlight", text: "", quote: "kept", createdAt: 1, updatedAt: 1 });
    const audio = new Dexie(`${guestName}-audio`);
    audio.version(1).stores({ lessons: "key, [workspaceId+packId]", files: "key" });
    await audio.table("lessons").put({ key: "w~p~l1", workspaceId: "w", packId: "p", lessonId: "l1" });
    await audio.table("files").put({ key: "w~p~l1", file: new Uint8Array([1, 2, 3]) });
    audio.close();
    localStorage.setItem("learningOs.teachback.v2.g-yes.pk.c1", "draft text");

    const result = await reconcileDevice({ uid: "acct-yes", isAnonymous: false }, guest);
    expect(result).toEqual({ change: "switched", copied: true });
    const target = new Dexie(`${dbNameFor("acct-yes")}-audio`);
    await target.open();
    expect(await target.table("lessons").count()).toBe(1);
    expect(Array.from((await target.table("files").get("w~p~l1")).file as Uint8Array)).toEqual([1, 2, 3]);
    target.close();
    expect(localStorage.getItem("learningOs.teachback.v2.acct-yes.pk.c1")).toBe("draft text");
    // The guest's own copy of the audio is gone (not left for whoever takes the name next).
    expect((await indexedDB.databases()).map((d) => d.name)).not.toContain(`${guestName}-audio`);
    await Dexie.delete(`${dbNameFor("acct-yes")}-audio`);
    await new LearningOsDB(dbNameFor("acct-yes")).delete();
    await learnerStorage("acct-yes").db.delete();
    localStorage.clear();
  });
});
