import { storage } from "../lib/storage";

/**
 * Which workspace on the server a local pack belongs to. A pack built on this device and never published has no
 * entry: there is nobody to send a teacher summary to. Publishing or downloading a pack sets it.
 * Kept per person, because pack ids are only unique inside one workspace and a device can be shared.
 */
const key = (uid: string, packId: string) => `learning-os:pack-origin:${uid}:${packId}`;

export function setPackWorkspace(uid: string, packId: string, workspaceId: string): void {
  storage.set(key(uid, packId), workspaceId);
}

export function workspaceOfPack(uid: string, packId: string): string | null {
  return storage.get(key(uid, packId)) ?? null;
}
