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
  return storage.get(NAME_KEY) ?? BASE_DB;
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

/** Forget which database a person had (their data was deleted). */
export const forgetDb = (uid: string): void => rememberDb(uid, null);

export function setDeviceOwner(owner: DeviceOwner | null, dbName?: string): void {
  if (owner) {
    storage.set(OWNER_KEY, JSON.stringify(owner));
    // Remember where this person's data lives, so signing back in finds it (the first person's is the plain name).
    rememberDb(owner.uid, dbName ?? activeDbName());
  } else storage.remove(OWNER_KEY);
  if (dbName) storage.set(NAME_KEY, dbName);
}

export const dbNameFor = (uid: string): string => `${BASE_DB}-${uid}`;

/** The database a person already has on this device, or the one they will get. */
export const dbNameForUid = (uid: string): string => dbMap()[uid] ?? dbNameFor(uid);
