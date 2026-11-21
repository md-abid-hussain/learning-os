import { personalWorkspaceId, splitStateDocId, stateDocId, type StudyEvent } from "@learning-os/schema";
import type { EventStore } from "@learning-os/learner-model";
import type { PackRepository, StoredPack } from "../packs/repository";
import { SAMPLE_PACK_ID } from "../packs/seed";
import { storage } from "../lib/storage";

/**
 * A guest's work lives on this device only, under the guest's own id: packs in the Personal workspace `p_<uid>`,
 * study events in `learning-os-learner-<uid>`. Linking keeps the id, so nothing moves. Signing in to an account that
 * already exists changes the id, so the work has to be copied across by hand. These helpers do that, and delete it
 * once it can never be reached again.
 */

export interface GuestWork {
  packs: StoredPack[];
  events: StudyEvent[];
}

/** What a guest can have made: packs built here (the bundled sample comes back by itself) and the study events of those packs. */
export async function readGuestWork(guestUid: string, repo: PackRepository, events: EventStore): Promise<GuestWork> {
  const workspaceId = personalWorkspaceId(guestUid);
  const summaries = await repo.list(workspaceId);
  const packs: StoredPack[] = [];
  const studied: StudyEvent[] = [];
  for (const summary of summaries) {
    if (summary.origin !== "local" || summary.packId === SAMPLE_PACK_ID) continue;
    const stored = await repo.get(workspaceId, summary.packId);
    if (!stored) continue;
    packs.push(stored);
    studied.push(...(await events.readAll(stateDocId(workspaceId, summary.packId))));
  }
  // Practice on the bundled sample counts too: it is the same sample in every account.
  studied.push(...(await events.readAll(stateDocId(workspaceId, SAMPLE_PACK_ID))));
  return { packs, events: studied };
}

/** Add the guest's work to the account's Personal workspace. Saving a pack or an event twice changes nothing, so a retry is safe. */
export async function writeGuestWork(work: GuestWork, uid: string, repo: PackRepository, events: EventStore): Promise<void> {
  const workspaceId = personalWorkspaceId(uid);
  for (const stored of work.packs) {
    // Never overwrite a pack the account already has under the same id.
    if (await repo.get(workspaceId, stored.packId, stored.version)) continue;
    await repo.save(workspaceId, stored.pack, { version: stored.version, origin: stored.origin, savedAt: stored.savedAt });
  }
  // Study data is keyed by workspace and pack (MD-343): the guest's key names the guest's Personal workspace, the account's must name its own.
  const moved = work.events.map((e) => {
    const scoped = splitStateDocId(e.packId);
    return { ...e, packId: stateDocId(workspaceId, scoped?.packId ?? e.packId) };
  });
  if (moved.length > 0) await events.append(moved);
}

/** Remove what a guest left on this device. Only called when the guest can never sign back in, or after a successful copy. */
export async function discardGuestWork(guestUid: string, repo: PackRepository, deleteLearnerDb: (uid: string) => Promise<void>): Promise<void> {
  const workspaceId = personalWorkspaceId(guestUid);
  const summaries = await repo.list(workspaceId).catch(() => []);
  for (const summary of summaries) {
    await repo.delete(workspaceId, summary.packId).catch(() => undefined);
    storage.remove(`learning-os:pack-origin:${guestUid}:${summary.packId}`);
    storage.remove(`learning-os:pack-origin:${guestUid}:${stateDocId(workspaceId, summary.packId)}`);
  }
  await deleteLearnerDb(guestUid).catch(() => undefined);
}
