import { useCallback, useEffect, useState } from "react";
import { openPackRepository } from "./dexieRepository";
import { MemoryPackRepository } from "./memoryRepository";
import type { PackRepository, PackSummary, StoredPack } from "./repository";
import { ensureSamplePack } from "./seed";
import { warmPackIndex } from "@/study/packSearch";

let repository: PackRepository | null = null;
const changeListeners = new Set<() => void>();

/** The one pack cache of this device. Uses memory where the browser has no IndexedDB at all. */
export function getPackRepository(): PackRepository {
  repository ??= typeof indexedDB === "undefined" ? new MemoryPackRepository() : openPackRepository();
  return repository;
}

/** Tests and the download code swap the repository. */
export function setPackRepository(next: PackRepository | null): void {
  repository = next;
  seeded.clear();
}

/** Call after a pack is saved or deleted, so open screens reload. */
export function notifyPacksChanged(): void {
  for (const listener of changeListeners) listener();
}

const seeded = new Map<string, Promise<void>>();

/** Add the sample chapter to a Personal workspace once per session of the app (and once ever per workspace). Never throws. */
function seedWorkspace(workspaceId: string, type: string): Promise<void> {
  // A teacher's, group's or organisation's library holds only what was published to it.
  if (type !== "personal") return Promise.resolve();
  let pending = seeded.get(workspaceId);
  if (!pending) {
    pending = ensureSamplePack(getPackRepository(), workspaceId).catch(() => {
      // A failed seed leaves the Library empty rather than breaking the screen; the next open tries again.
      seeded.delete(workspaceId);
    });
    seeded.set(workspaceId, pending);
  }
  return pending;
}

type Load<T> = { status: "loading" } | { status: "ready"; value: T } | { status: "error" };

function useStored<T>(read: () => Promise<T>, key: string): { load: Load<T>; reload(): void } {
  const [state, setState] = useState<{ key: string; load: Load<T> }>({ key, load: { status: "loading" } });
  const [tick, setTick] = useState(0);
  // Another pack or workspace is a new load: until it arrives, nothing of the previous one is shown.
  const load: Load<T> = state.key === key ? state.load : { status: "loading" };
  useEffect(() => {
    let live = true;
    read().then(
      (value) => live && setState({ key, load: { status: "ready", value } }),
      () => live && setState({ key, load: { status: "error" } }),
    );
    return () => {
      live = false;
    };
    // `read` is rebuilt every render; the key says when its inputs change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, tick]);
  useEffect(() => {
    const listener = () => setTick((n) => n + 1);
    changeListeners.add(listener);
    return () => void changeListeners.delete(listener);
  }, []);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  return { load, reload };
}

/** Packs of a workspace on this device. */
export function usePackList(workspace: { id: string; type: string }) {
  return useStored<PackSummary[]>(async () => {
    await seedWorkspace(workspace.id, workspace.type);
    return getPackRepository().list(workspace.id);
  }, `list:${workspace.id}`);
}

/** The newest version of one pack on this device; `value` is null when it is not saved here. */
export function usePackRecord(workspace: { id: string; type: string }, packId: string) {
  return useStored<StoredPack | null>(async () => {
    await seedWorkspace(workspace.id, workspace.type);
    const stored = await getPackRepository().get(workspace.id, packId);
    // The search index of a pack is built when the pack is read here, so the first search on it is instant.
    if (stored) warmPackIndex(stored.pack);
    return stored;
  }, `pack:${workspace.id}:${packId}`);
}
