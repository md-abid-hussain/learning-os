import { personalWorkspaceId, splitStateDocId, stateDocId } from "@learning-os/schema";
import { storage } from "../lib/storage";

/**
 * Study data is keyed by workspace and pack together (`stateDocId`: "workspaceId~packId"), because pack ids are only unique
 * inside one workspace (MD-343). The learner model treats that key as an opaque pack id.
 *
 * This file remembers which (workspace, pack) pairs have a home on the server, so teacher summaries are only attempted for
 * those, and maps study data written before the change (a bare pack id) to its key. Kept per person, because a device can be
 * shared. A pack built on this device and never published has no entry: there is nobody to report to.
 */
const key = (uid: string, workspaceId: string, packId: string) => `learning-os:pack-origin:${uid}:${stateDocId(workspaceId, packId)}`;
/** Before MD-343 the first workspace that held a pack id was stored under the bare id. Still read, never written. */
const legacyKey = (uid: string, packId: string) => `learning-os:pack-origin:${uid}:${packId}`;

/** This pack now has a home on the server in this workspace (published from here, or downloaded). */
export function setPackWorkspace(uid: string, packId: string, workspaceId: string): void {
  storage.set(key(uid, workspaceId, packId), "1");
}

export function isPackOnServer(uid: string, workspaceId: string, packId: string): boolean {
  return storage.get(key(uid, workspaceId, packId)) !== null || storage.get(legacyKey(uid, packId)) === workspaceId;
}

/**
 * The study key for study data that carries a bare pack id: the workspace that first held that pack id on this device, or the
 * person's personal workspace when it was never published. A key that is already scoped is returned unchanged, so this can be
 * applied to anything, any number of times.
 */
export function adoptLegacyPackId(uid: string, packKey: string): string {
  if (splitStateDocId(packKey) !== null) return packKey;
  return stateDocId(storage.get(legacyKey(uid, packKey)) ?? personalWorkspaceId(uid), packKey);
}
