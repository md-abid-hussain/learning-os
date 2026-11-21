import { getServices } from "../firebase";
import { setPackWorkspace } from "../sync/packOrigins";
import { downloadPack, publishPack, refreshPacks, PackStoreError, type PackStoreErrorCode, type PackStoreDeps, type PublishResult, type RefreshResult } from "./cloudStore";
import { getPackRepository, notifyPacksChanged } from "./store";

export { PackStoreError };

/** What the person sees for each failure. The server's own text never reaches the screen. */
export const PACK_STORE_MESSAGE: Record<PackStoreErrorCode, string> = {
  offline: "You're offline, or the server didn't answer. Your packs on this device still work. Try again when you're back online.",
  denied: "Your account can't do this in this workspace yet.",
  invalid: "This pack doesn't fit what the workspace accepts (a title, level or subject is too long).",
  corrupt: "The pack on the server didn't check out, so it wasn't saved. Nothing on this device changed.",
  stale: "The workspace changed while publishing. Refresh and try again.",
  missing: "That pack isn't available.",
};

export const messageFor = (error: unknown): string => PACK_STORE_MESSAGE[error instanceof PackStoreError ? error.code : "offline"];

function deps(uid: string): PackStoreDeps {
  const services = getServices();
  if (!services) throw new PackStoreError("offline", "Firebase is not configured.");
  return {
    db: services.db,
    uid,
    repo: getPackRepository(),
    onStored: ({ workspaceId, packId }) => {
      // This pack now has a home on the server: teacher summaries for it can be written there (per workspace and pack).
      setPackWorkspace(uid, packId, workspaceId);
      notifyPacksChanged();
    },
  };
}

/** Publish a pack saved on this device to a workspace: to every member, or (with `batchIds`) to those batches only. */
export const publishToWorkspace = (uid: string, workspaceId: string, packId: string, localVersion?: number, batchIds?: string[]): Promise<PublishResult> =>
  publishPack(deps(uid), workspaceId, packId, { localVersion, batchIds });

/** "Get packs": download every new or updated published pack of a workspace. */
export const getPacks = (uid: string, workspaceId: string): Promise<RefreshResult> => refreshPacks(deps(uid), workspaceId);

export const getOnePack = (uid: string, workspaceId: string, packId: string, version?: number) => downloadPack(deps(uid), workspaceId, packId, version);
