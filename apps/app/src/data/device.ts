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

export function setDeviceOwner(owner: DeviceOwner | null, dbName?: string): void {
  if (owner) storage.set(OWNER_KEY, JSON.stringify(owner));
  else storage.remove(OWNER_KEY);
  if (dbName) storage.set(NAME_KEY, dbName);
}

export const dbNameFor = (uid: string): string => `${BASE_DB}-${uid}`;
