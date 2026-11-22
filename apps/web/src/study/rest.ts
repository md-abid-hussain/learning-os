import { storage } from "@/lib/storage";

/** Sunday rest belongs to one person and one workspace. An old account-wide flag is not read. */
export function restSundaysKey(uid: string, workspaceId: string): string {
  return `learning-os:rest-sundays:${uid}:${workspaceId}`;
}

export function readRestSundays(uid: string, workspaceId: string): boolean {
  return storage.get(restSundaysKey(uid, workspaceId)) === "1";
}

export function writeRestSundays(uid: string, workspaceId: string, rest: boolean) {
  storage.set(restSundaysKey(uid, workspaceId), rest ? "1" : "0");
}
