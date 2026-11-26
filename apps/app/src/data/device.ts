import { storage } from "@/kernel/storage";

/**
 * Whose data this browser is showing. Each person's courses, packs, sources, threads and jobs live in their own IndexedDB
 * database (`learning-os-app-<uid>`), so a shared computer never mixes two people. The very first guest uses the plain name
 * (nothing is known about them yet) and keeps it; whoever signs in later gets their own.
 */
export const BASE_DB = "learning-os-app";
const NAME_KEY = "los.dbName";
const OWNER_KEY = "los.dbOwner";

export interface DeviceOwner {
  uid: string;
  guest: boolean;
}

/** The database this page load opens. Read once, when `db` is created: changing it means reloading the page. */
export function activeDbName(): string {
  const wid = activeWorkspaceId();
  const person = personDbName();
  return wid ? `${person}-w-${wid}` : person;
}

/** The database that holds a person's own (Personal workspace) data. */
export const personDbName = (): string => storage.get(NAME_KEY) ?? BASE_DB;

/**
 * Group and organisation workspaces keep their courses, sources and threads apart from the person's Personal ones, in a
 * database of their own (`<person's database>-w-<workspace id>`). The choice is remembered with the uid it was made for,
 * so a different person on this browser never lands in someone else's workspace. Changing it means reloading the page.
 */
const WORKSPACE_KEY = "los.workspace";

export function activeWorkspaceId(): string | null {
  try {
    const v = JSON.parse(storage.get(WORKSPACE_KEY) ?? "null") as { uid?: unknown; wid?: unknown } | null;
    const owner = deviceOwner();
    return v && owner && v.uid === owner.uid && typeof v.wid === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(v.wid) && !v.wid.startsWith("p_") ? v.wid : null;
  } catch {
    return null;
  }
}

/** Open a group or organisation workspace (or `null` for Personal) on this device. The caller reloads the page. */
export function setActiveWorkspace(uid: string, wid: string | null): void {
  if (wid && !wid.startsWith("p_")) storage.set(WORKSPACE_KEY, JSON.stringify({ uid, wid }));
  else storage.remove(WORKSPACE_KEY);
}

export function deviceOwner(): DeviceOwner | null {
  try {
    const v = JSON.parse(storage.get(OWNER_KEY) ?? "null") as Partial<DeviceOwner> | null;
    return v && typeof v.uid === "string" ? { uid: v.uid, guest: v.guest === true } : null;
  } catch {
    return null;
  }
}

const MAP_KEY = "los.dbByUid";

function dbMap(): Record<string, string> {
  try {
    const v = JSON.parse(storage.get(MAP_KEY) ?? "{}") as unknown;
    return v && typeof v === "object" ? (v as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function rememberDb(uid: string, dbName: string | null): void {
  const map = dbMap();
  if (dbName) map[uid] = dbName;
  else delete map[uid];
  storage.set(MAP_KEY, JSON.stringify(map));
}

/** The person a database belongs to on this device, or null. */
export const uidOfDb = (dbName: string): string | null => Object.entries(dbMap()).find(([, name]) => name === dbName)?.[0] ?? null;

/** Forget which database a person had (their data was deleted). */
export const forgetDb = (uid: string): void => rememberDb(uid, null);

export function setDeviceOwner(owner: DeviceOwner | null, dbName?: string): void {
  if (owner) {
    storage.set(OWNER_KEY, JSON.stringify(owner));
    // Remember where this person's data lives, so signing back in finds it (the first person's is the plain name).
    rememberDb(owner.uid, dbName ?? personDbName());
  } else storage.remove(OWNER_KEY);
  if (dbName) storage.set(NAME_KEY, dbName);
}

/**
 * A browser-storage key for something one person wrote (an unsent drawing, a draft explanation, a reading level): the signed-in
 * person's uid is part of it, so two people on one browser never see each other's. Read when it is used (the owner is in
 * storage, so this works before sign-in has finished); with nobody known yet it is the placeholder "-".
 */
export const personalKey = (prefix: string, ...parts: string[]): string => `${prefix}.${deviceOwner()?.uid ?? "-"}.${parts.join(".")}`;

export const dbNameFor = (uid: string): string => `${BASE_DB}-${uid}`;

/** The database a person already has on this device, or the one they will get. */
export const dbNameForUid = (uid: string): string => dbMap()[uid] ?? dbNameFor(uid);
