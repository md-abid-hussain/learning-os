import { personalWorkspaceId, splitStateDocId, stateDocId } from "@learning-os/schema";
import Dexie from "dexie";
import { LearningOsDB } from "@/data/db";
import { dbNameForUid, deviceOwner, forgetDb, setDeviceOwner, type DeviceOwner } from "@/data/device";
import { learnerStorage } from "@/features/study/lib/store";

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
