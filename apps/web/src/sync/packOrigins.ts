import { storage } from "../lib/storage";

/**
 * Which workspace on the server a local pack belongs to. A pack built on this device and never published has no
 * entry: there is nobody to send a teacher summary to. Publishing or downloading a pack sets it.
 * Kept per person, because pack ids are only unique inside one workspace and a device can be shared.
 */
const key = (uid: string, packId: string) => `learning-os:pack-origin:${uid}:${packId}`;

/**
 * Remember where a pack came from. The first workspace wins: pack ids are only unique inside one workspace, and the
 * learner model keys study data by pack id alone (MD-343), so a second workspace with the same pack id must not
 * redirect the first one's teacher summaries. Returns false when another workspace already holds this pack id.
 */
export function setPackWorkspace(uid: string, packId: string, workspaceId: string): boolean {
  const existing = storage.get(key(uid, packId));
  if (existing !== null && existing !== workspaceId) return false;
  storage.set(key(uid, packId), workspaceId);
  return true;
}

export function workspaceOfPack(uid: string, packId: string): string | null {
  return storage.get(key(uid, packId)) ?? null;
}
