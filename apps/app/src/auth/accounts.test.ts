import Dexie from "dexie";
import { beforeEach, describe, expect, it } from "vitest";
import { LearningOsDB } from "@/data/db";
import { BASE_DB, activeDbName, dbNameFor, deviceOwner, setDeviceOwner } from "@/data/device";
import { learnerStorage } from "@/features/study/lib/store";
import { personalWorkspaceId, stateDocId } from "@learning-os/schema";
import { reconcileDevice, takeJustCopied } from "./accounts";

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
