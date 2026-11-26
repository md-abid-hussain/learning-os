import { personalWorkspaceId, splitStateDocId, stateDocId } from "@learning-os/schema";
import Dexie from "dexie";
import { LearningOsDB } from "@/data/db";
import { dbNameForUid, deviceOwner, forgetDb, setDeviceOwner, type DeviceOwner } from "@/data/device";
import { getExamStore } from "@/features/classroom/exam/local";
import { learnerStorage } from "@/features/study/lib/store";
import { storage } from "@/kernel/storage";

/** Tables that carry the learner's own work. Jobs and build checkpoints belong to the session that made them and are not carried over. */
const WORK_TABLES = ["kv", "courses", "packs", "sources", "passages", "sourceTexts", "threads", "messages", "notes"] as const;

/** Copy a person's work from one device database to another. Putting a row twice changes nothing, so a retry is safe. */
export async function copyWork(from: LearningOsDB, to: LearningOsDB): Promise<number> {
  let rows = 0;
  for (const name of WORK_TABLES) {
    const all = await (from[name] as Dexie.Table).toArray();
    // The seed marker travels with the data: a signed-in account must not be re-seeded with the samples it already has.
    if (all.length > 0) await (to[name] as Dexie.Table).bulkPut(all);
    rows += all.length;
  }
  return rows;
}

/**
 * Study history follows the packs: events are filed under `<workspace>~<pack>` and a person's workspace is `p_<uid>`, so a
 * guest's events are read under the guest's key and written under the account's.
 */
export async function copyStudyEvents(guestUid: string, uid: string, packIds: readonly string[]): Promise<number> {
  const from = learnerStorage(guestUid).events;
  const to = learnerStorage(uid).events;
  let moved = 0;
  for (const packId of packIds) {
    const events = await from.readAll(stateDocId(personalWorkspaceId(guestUid), packId));
    if (events.length === 0) continue;
    const rekeyed = events.map((e) => ({ ...e, packId: stateDocId(personalWorkspaceId(uid), splitStateDocId(e.packId)?.packId ?? packId) }));
    moved += await to.append(rekeyed);
  }
  return moved;
}

export async function deleteDeviceData(owner: DeviceOwner, dbName: string): Promise<void> {
  await Dexie.delete(dbName).catch(() => undefined);
  await learnerStorage(owner.uid).db.delete().catch(() => undefined);
}

/** Drawings, drafts and levels written before they were kept per person: their keys name no one, so they belong to no one. Removed. */
export function purgeLegacyPersonalKeys(): void {
  try {
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const k = localStorage.key(i);
      if (!k) continue;
      const legacyInk = k.startsWith("learningOs.ink.v1.") && !k.startsWith("learningOs.ink.v1.test.");
      if (legacyInk || k.startsWith("learningOs.teachback.v1.") || k === "los.readerLevel") localStorage.removeItem(k);
    }
  } catch {
    // Storage blocked: nothing was kept either.
  }
}

/** Every browser-storage key that names this person (their uid is part of it). */
function keysOf(uid: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < localStorage.length; i += 1) {
    const k = localStorage.key(i);
    if (!k) continue;
    const ours = k.startsWith("los.") || k.startsWith("learningOs.") || k.startsWith("learning-os:");
    // `.uid.` and `.uid` (per-person keys), `~uid.` (a test attempt's drawings), `:uid` (workspace and group names).
    if (ours && (k.includes(`.${uid}.`) || k.endsWith(`.${uid}`) || k.includes(`~${uid}.`) || k.endsWith(`:${uid}`))) out.push(k);
  }
  return out;
}

/** The databases of this person on this device: their own, its saved audio, and their group workspaces' (and those workspaces' audio). */
async function databasesOf(uid: string): Promise<{ own: string[]; workspaces: string[] }> {
  const base = dbNameForUid(uid);
  let known: string[] = [];
  try {
    known = ((await indexedDB.databases?.()) ?? []).map((d) => d.name ?? "").filter(Boolean);
  } catch {
    // Not offered by this browser: the names this app uses are deleted below anyway.
  }
  // Only `<base>-w-…` is theirs: the plain first name (`learning-os-app`) is also the start of everyone else's (`learning-os-app-<uid>`).
  const workspaces = known.filter((n) => n.startsWith(`${base}-w-`));
  return { own: [base, `${base}-audio`, `learning-os-learner-${uid}`, `learning-os-kernel-${uid}`], workspaces };
}

export type RemoveBlock = "group-work" | "unsent-test";

/**
 * What would be lost for good: work made in a group workspace (it stays on this device, it never syncs to the account) and test
 * answers the class has not received yet. Either one means nothing is removed.
 */
export async function whatWouldBeLost(uid: string): Promise<RemoveBlock | null> {
  if (await getExamStore().hasUnsynced(uid).catch(() => true)) return "unsent-test";
  const { workspaces } = await databasesOf(uid);
  for (const name of workspaces.filter((n) => !n.endsWith("-audio"))) {
    const db = new LearningOsDB(name);
    try {
      const rows = (await Promise.all([db.courses.count(), db.packs.count(), db.sources.count(), db.threads.count(), db.notes.count()])).reduce((a, b) => a + b, 0);
      if (rows > 0) return "group-work";
    } catch {
      return "group-work";
    } finally {
      db.close();
    }
  }
  return null;
}

/**
 * "Remove my data from this device": everything this person has on this browser, every per-person store: their databases (courses,
 * sources, threads and the workspace databases, saved audio), the learner model's events, the Kernel's queue and traces, their test
 * attempts, and the keys in browser storage that name them. What is in their account is untouched, and signing in again brings it
 * back. Nobody else's data and nothing about the device itself (the speed measured, the theme) is removed.
 */
export async function removeDeviceData(uid: string, openDb?: LearningOsDB): Promise<void> {
  openDb?.close();
  const { own, workspaces } = await databasesOf(uid);
  const names = new Set([...own, ...workspaces]);
  for (const name of names) await Dexie.delete(name).catch(() => undefined);
  await getExamStore().removeAttempts(uid).catch(() => undefined);
  try {
    for (const k of keysOf(uid)) localStorage.removeItem(k);
    const owner = deviceOwner();
    if (owner?.uid === uid) {
      setDeviceOwner(null);
      storage.remove("los.dbName");
    }
    try {
      const chosen = JSON.parse(storage.get("los.workspace") ?? "null") as { uid?: unknown } | null;
      if (chosen?.uid === uid) storage.remove("los.workspace");
    } catch {
      storage.remove("los.workspace");
    }
    forgetDb(uid);
  } catch {
    // Without storage there is nothing left to remove.
  }
}

export type Reconciled = { change: "none" } | { change: "switched"; copied: boolean };

const JUST_COPIED = "los.justCopied";
export const takeJustCopied = (): boolean => {
  try {
    const v = sessionStorage.getItem(JUST_COPIED) === "1";
    sessionStorage.removeItem(JUST_COPIED);
    return v;
  } catch {
    return false;
  }
};

/**
 * Called on every sign-in. The first person on a device claims the database that is already open. Linking a guest to an
 * account keeps the same uid, so nothing moves. A different uid means a different person: they get their own database, and a
 * guest who signed in to an account brings their work along (copied, then the guest's copy is deleted). The page then reloads
 * so everything reads the new database.
 */
export async function reconcileDevice(user: { uid: string; isAnonymous: boolean }, currentDb: LearningOsDB): Promise<Reconciled> {
  const owner = deviceOwner();
  if (!owner) {
    setDeviceOwner({ uid: user.uid, guest: user.isAnonymous });
    return { change: "none" };
  }
  if (owner.uid === user.uid) {
    if (owner.guest !== user.isAnonymous) setDeviceOwner({ uid: user.uid, guest: user.isAnonymous });
    return { change: "none" };
  }
  const target = dbNameForUid(user.uid);
  let copied = false;
  if (owner.guest && !user.isAnonymous) {
    // The guest signed in to an account: bring their work across before anything is deleted.
    const to = new LearningOsDB(target);
    try {
      const packIds = (await currentDb.packs.toCollection().primaryKeys()) as string[];
      await copyWork(currentDb, to);
      await copyStudyEvents(owner.uid, user.uid, packIds);
      copied = true;
    } finally {
      to.close();
    }
  }
  if (owner.guest) {
    currentDb.close();
    await deleteDeviceData(owner, currentDb.name);
    forgetDb(owner.uid);
  }
  setDeviceOwner({ uid: user.uid, guest: user.isAnonymous }, target);
  try {
    if (copied) sessionStorage.setItem(JUST_COPIED, "1");
  } catch {
    // Private mode: the account still has its work, only the notice is lost.
  }
  return { change: "switched", copied };
}
