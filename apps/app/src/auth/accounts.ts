import { personalWorkspaceId, splitStateDocId, stateDocId } from "@learning-os/schema";
import Dexie, { type IndexableType } from "dexie";
import { LearningOsDB } from "@/data/db";
import { dbNameForUid, deviceOwner, forgetDb, setDeviceOwner, uidOfDb, type DeviceOwner } from "@/data/device";
import { getExamStore } from "@/features/classroom/exam/local";
import { forgetLearnerStorage, learnerStorage } from "@/features/study/lib/store";
import { sampleIds } from "@/data/seed";
import { MAX_STROKES, nextStrokeId, parseDrawing, serializeDrawing } from "@/features/study/lib/ink";
import { storage } from "@/kernel/storage";

/** Tables that carry the learner's own work. Jobs and build checkpoints belong to the session that made them and are not carried over. */
const WORK_TABLES = ["kv", "courses", "packs", "sources", "passages", "sourceTexts", "threads", "messages", "notes"] as const;

/** Tables whose rows say when they last changed: the newer copy of a row wins. The others have no change time; their ids are random, so the same id on both sides is the same row. */
const DATED_TABLES = new Set<string>(["kv", "courses", "packs", "threads", "notes"]);

/**
 * The row to keep when both databases have it: for a dated table the newer one (`updatedAt`), and the account's own on a tie; for
 * an undated table (sources, passages, a source's text, messages: written once, same id means same thing) the account's own.
 * Pure, so it can be checked on its own.
 */
export function keepRow<T extends { updatedAt?: unknown }>(table: string, existing: T | undefined, incoming: T): T {
  if (existing === undefined) return incoming;
  if (!DATED_TABLES.has(table)) return existing;
  const a = typeof existing.updatedAt === "number" ? existing.updatedAt : -Infinity;
  const b = typeof incoming.updatedAt === "number" ? incoming.updatedAt : -Infinity;
  return b > a ? incoming : existing;
}

/**
 * Bring a person's work from one device database into another. When the target already has a row (an account that has been
 * used on this device), the rows are merged (`keepRow`), so the account's newer work is never overwritten by an older guest
 * copy. Writing the same rows twice changes nothing, so a retry is safe.
 */
export async function copyWork(from: LearningOsDB, to: LearningOsDB): Promise<number> {
  let rows = 0;
  for (const name of WORK_TABLES) {
    const source = from[name] as Dexie.Table;
    const target = to[name] as Dexie.Table;
    const all = await source.toArray();
    if (all.length === 0) continue;
    // The keys are read from the rows themselves (every work table keeps its key inside the row), so they always line up.
    const keyPath = source.schema.primKey.keyPath as string;
    const keys = all.map((row) => (row as Record<string, unknown>)[keyPath] as IndexableType);
    const have = await target.bulkGet(keys);
    // The seed marker travels with the data: a signed-in account must not be re-seeded with the samples it already has.
    const chosen = all.filter((row, i) => keepRow(name, have[i] as { updatedAt?: unknown } | undefined, row as { updatedAt?: unknown }) === row);
    if (chosen.length > 0) await target.bulkPut(chosen);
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
  // Its saved audio too: it was copied to the account on Yes, and left behind it would be found by whoever takes this database name next.
  await Dexie.delete(`${dbName}-audio`).catch(() => undefined);
  await learnerStorage(owner.uid).db.delete().catch(() => undefined);
  // The open handle belonged to a database that is gone: the next use opens a fresh one instead of reusing it.
  forgetLearnerStorage(owner.uid);
}

/**
 * An account's first writes must carry an account token. Linking a guest to an account keeps the uid, but the ID token cached
 * from the guest's time still says "anonymous" until it refreshes (up to about an hour), and the rules refuse every write under
 * `users/{uid}` from an anonymous token. So before sync starts, a token that disagrees with the user is replaced by a fresh one.
 * Costs nothing when the token already matches. Says whether the token is ready; a failure (offline) is tried again before every
 * sync round, and the `online` event starts one.
 */
export async function ensureAccountToken(user: { isAnonymous: boolean; getIdTokenResult(): Promise<{ signInProvider: string | null }>; getIdToken(forceRefresh?: boolean): Promise<string> }): Promise<boolean> {
  if (user.isAnonymous) return true; // a guest syncs nothing: there is no token to fix
  try {
    const { signInProvider } = await user.getIdTokenResult();
    if (signInProvider === "anonymous") await user.getIdToken(true);
    return true;
  } catch (error) {
    console.warn("Could not refresh the sign-in token before syncing", error);
    return false; // the caller tries again: before each sync round, and when the device comes back online
  }
}

/** Whether signing in `user` will bring a guest's work into an account (a copy that takes a moment and can fail). */
export function willMoveGuestWork(user: { uid: string; isAnonymous: boolean }): boolean {
  const owner = deviceOwner();
  return Boolean(owner && owner.guest && owner.uid !== user.uid && !user.isAnonymous);
}

/** Jobs that have not finished (packages/jobs ACTIVE_STATES): they belong to the guest's session and are not carried over, but the guest should be asked. */
const ACTIVE_JOB_STATES = ["queued", "running", "paused"];

/** Browser-storage keys of a guest's own work: teach-back drafts and drawings (a reading level is a preference, not work). */
const WORK_KEY_PREFIXES = ["learningOs.teachback.v2.", "learningOs.ink.v2."];
/** A test attempt's drawings: `learningOs.ink.v1.test.<test>~<uid>.<question>`. */
const EXAM_INK_PREFIX = "learningOs.ink.v1.test.";

/** `key` filed under `uid`'s name instead of `from`'s, or null when the key is not one of `from`'s work keys. */
function rekeyed(key: string, from: string, uid: string): string | null {
  for (const p of WORK_KEY_PREFIXES) if (key.startsWith(`${p}${from}.`)) return `${p}${uid}.${key.slice(`${p}${from}.`.length)}`;
  if (key.startsWith(EXAM_INK_PREFIX) && key.includes(`~${from}.`)) return key.replace(`~${from}.`, `~${uid}.`);
  return null;
}

/** The keys of `uid`'s drafts and drawings (including a test attempt's). */
export function guestWorkKeys(uid: string): string[] {
  const out: string[] = [];
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k && rekeyed(k, uid, "-") !== null) out.push(k);
    }
  } catch {
    // Storage cannot be read: nothing is claimed here.
  }
  return out;
}

/**
 * What a key holds when both the guest and the account have one for the same thing: a drawing keeps both sets of strokes, a draft
 * keeps both texts (the account's first). Nothing the guest wrote is dropped.
 */
export function mergeWorkValue(key: string, account: string, guest: string): string {
  if (account === guest) return account;
  const a = parseDrawing(account);
  const g = parseDrawing(guest);
  if (a && g) {
    const first = nextStrokeId(a.strokes);
    // As many of the guest's strokes as the drawing can hold (a drawing over the limit would not be read back at all).
    const room = Math.max(0, MAX_STROKES - a.strokes.length);
    return serializeDrawing({ ...a, strokes: [...a.strokes, ...g.strokes.slice(0, room).map((stroke, i) => ({ ...stroke, id: first + i }))] });
  }
  if (key.startsWith("learningOs.ink.")) return a ? account : guest; // a drawing that cannot be read is replaced by the one that can
  return `${account}

${guest}`;
}

/** A guest's drafts and drawings, filed under the account instead (merged with the account's own when both have one). The guest's keys are removed once written. */
export function moveGuestWorkKeys(guestUid: string, uid: string): number {
  let moved = 0;
  for (const key of guestWorkKeys(guestUid)) {
    const value = localStorage.getItem(key);
    const target = rekeyed(key, guestUid, uid);
    if (value === null || target === null) continue;
    try {
      const existing = localStorage.getItem(target);
      localStorage.setItem(target, existing === null ? value : mergeWorkValue(key, existing, value));
    } catch {
      continue; // storage is full: the guest's key stays where it is, and the rest are still tried
    }
    localStorage.removeItem(key);
    moved += 1;
  }
  return moved;
}

/** Whether a database of this name exists and holds any row (without creating it when it does not exist). */
async function databaseHasRows(name: string): Promise<boolean> {
  const known = ((await indexedDB.databases?.()) ?? []).map((d) => d.name);
  if (typeof indexedDB.databases === "function" && !known.includes(name)) return false;
  const database = new Dexie(name);
  try {
    await database.open();
    for (const table of database.tables) if ((await table.count()) > 0) return true;
    return false;
  } catch (error) {
    // A browser that cannot list databases and a database that does not exist: there is nothing in it.
    if ((error as { name?: string }).name === "NoSuchDatabaseError") return false;
    throw error;
  } finally {
    database.close();
  }
}

/** Copy every row of one database to another of the same shape (saved audio: lessons and their files). Writing a row twice changes nothing. */
async function copyDatabaseRows(from: string, to: string): Promise<void> {
  if (!(await databaseHasRows(from))) return;
  const source = new Dexie(from);
  try {
    await source.open();
    const target = new Dexie(to);
    // The target gets the source's own schema, so the app opens it later as it opens any audio database.
    target.version(1).stores(Object.fromEntries(source.tables.map((t) => [t.name, [t.schema.primKey.src, ...t.schema.indexes.map((i) => i.src)].join(",")])));
    try {
      await target.open();
      for (const table of source.tables) {
        const rows = await table.toArray();
        if (rows.length > 0) await target.table(table.name).bulkPut(rows);
      }
    } finally {
      target.close();
    }
  } finally {
    source.close();
  }
}

/** The key that marks the bundled samples as already added (not something the person made). */
const SEED_MARKER = "seed.packs.v1";

/**
 * Whether the guest on this device has anything worth bringing into an account: a course, unit, source, note or chat of their own
 * (the bundled samples do not count, they are the same everywhere), a setting, study history, or a test not yet sent. A guest with
 * nothing is not asked, and nothing is moved. When in doubt (a table cannot be read) it says yes, so nothing is skipped by mistake.
 */
export async function guestHasWork(from: LearningOsDB, guestUid: string): Promise<boolean> {
  try {
    const sample = sampleIds();
    const keys = (key: unknown) => String(key);
    if ((await from.courses.toCollection().primaryKeys()).some((k) => !sample.courses.has(keys(k)))) return true;
    if ((await from.packs.toCollection().primaryKeys()).some((k) => !sample.packs.has(keys(k)))) return true;
    for (const name of ["sources", "passages", "sourceTexts", "threads", "messages", "notes"] as const) if ((await (from[name] as Dexie.Table).count()) > 0) return true;
    if ((await from.kv.toCollection().primaryKeys()).some((k) => keys(k) !== SEED_MARKER)) return true;
    if ((await learnerStorage(guestUid).db.table("events").count()) > 0) return true;
    // Work in progress and things that live outside the main tables: a build or a job still queued or running, a saved audio overview,
    // a teach-back draft or a drawing.
    if ((await from.builds.count()) > 0) return true;
    if ((await from.jobs.toArray()).some((j) => ACTIVE_JOB_STATES.includes(String((j as { state?: unknown }).state)))) return true;
    if (guestWorkKeys(guestUid).length > 0) return true;
    if (await databaseHasRows(`${from.name}-audio`)) return true;
    return (await whatWouldBeLost(guestUid)) !== null;
  } catch {
    return true;
  }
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
 * answers the class has not received yet (the person's, or those of a guest whose work they left here). Either one means nothing is removed.
 */
export async function whatWouldBeLost(uid: string): Promise<RemoveBlock | null> {
  // The person's own, and those of any guest whose work they left on this device (removing the person removes that too).
  for (const who of [uid, ...leftGuestsOf(uid)]) if (await getExamStore().hasUnsynced(who).catch(() => true)) return "unsent-test";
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
  // Guest work they chose not to bring into the account is theirs to remove too.
  // The list is taken and cleared first, so a list that points back at this person cannot make this run without end.
  const left = leftGuestsOf(uid);
  storage.remove(LEFT_GUEST_KEY(uid));
  for (const leftGuest of left) if (leftGuest !== uid) await removeDeviceData(leftGuest);
  openDb?.close();
  const { own, workspaces } = await databasesOf(uid);
  const names = new Set([...own, ...workspaces]);
  // Close the cached handle first, so no open connection holds up the delete.
  forgetLearnerStorage(uid);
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
/**
 * Whether the person already said "keep my work" for this sign-in (the "Keep my work" path: Google or an email link asked for
 * from a guest). Held in memory for the sign-in that follows, read once. Without it, the app asks before moving anything.
 */
let guestMoveConsent = false;
export const agreeToMoveGuestWork = (): void => {
  guestMoveConsent = true;
};
export const takeGuestMoveConsent = (): boolean => {
  const said = guestMoveConsent;
  guestMoveConsent = false;
  return said;
};

/** A guest's work the person chose not to bring into their account: it stays on this device, under the account's name for removal. */
const LEFT_GUEST_KEY = (uid: string) => `los.leftGuest.${uid}`;
/** Every guest whose work this account chose to leave on the device (a list: each No adds one). */
export function leftGuestsOf(uid: string): string[] {
  try {
    const v = JSON.parse(storage.get(LEFT_GUEST_KEY(uid)) ?? "[]") as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/**
 * `moveGuestWork` (default yes) is the person's answer when a guest signs in to an account: yes copies the guest's work into the
 * account and then removes the guest's copy; no leaves the guest's work exactly where it is (not merged, not deleted) and
 * remembers it with the account, so "Remove my data" can remove it later.
 */
export async function reconcileDevice(user: { uid: string; isAnonymous: boolean }, currentDb: LearningOsDB, options: { moveGuestWork?: boolean } = {}): Promise<Reconciled> {
  const moveGuestWork = options.moveGuestWork ?? true;
  const owner = deviceOwner();
  if (!owner) {
    // The database this page opened may still belong to someone else (a guest's work left on the device after a No): never
    // claim it. This person gets their own, and the page reloads onto it.
    const holder = uidOfDb(currentDb.name);
    if (holder && holder !== user.uid) {
      const own = dbNameForUid(user.uid);
      setDeviceOwner({ uid: user.uid, guest: user.isAnonymous }, own === currentDb.name ? `${currentDb.name}-${user.uid}` : own);
      return { change: "switched", copied: false };
    }
    setDeviceOwner({ uid: user.uid, guest: user.isAnonymous });
    return { change: "none" };
  }
  if (owner.uid === user.uid) {
    if (owner.guest !== user.isAnonymous) setDeviceOwner({ uid: user.uid, guest: user.isAnonymous });
    return { change: "none" };
  }
  const target = dbNameForUid(user.uid);
  let copied = false;
  if (owner.guest && !user.isAnonymous && !moveGuestWork) {
    // The person said no: the guest's work stays where it is. The account gets its own database; the guest's is left alone.
    storage.set(LEFT_GUEST_KEY(user.uid), JSON.stringify([...new Set([...leftGuestsOf(user.uid), owner.uid])]));
    setDeviceOwner({ uid: user.uid, guest: false }, target);
    return { change: "switched", copied: false };
  }
  if (owner.guest && !user.isAnonymous) {
    // The guest signed in to an account: bring their work across before anything is deleted.
    const to = new LearningOsDB(target);
    try {
      const packIds = (await currentDb.packs.toCollection().primaryKeys()) as string[];
      await copyWork(currentDb, to);
      await copyStudyEvents(owner.uid, user.uid, packIds);
      await copyDatabaseRows(`${currentDb.name}-audio`, `${target}-audio`);
      moveGuestWorkKeys(owner.uid, user.uid);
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
