import { useCallback, useEffect, useState } from "react";
import { openPackRepository } from "./dexieRepository";
import { MemoryPackRepository } from "./memoryRepository";
import type { PackRepository, PackSummary, StoredPack } from "./repository";
import { ensureSamplePack } from "./seed";

let repository: PackRepository | null = null;
const changeListeners = new Set<() => void>();

/** The one pack cache of this device. Falls back to memory where IndexedDB is blocked (some private windows). */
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

/** Add the sample chapter to a workspace once per session of the app (and once ever per workspace). Never throws. */
function seedWorkspace(workspaceId: string): Promise<void> {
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
  const [load, setLoad] = useState<Load<T>>({ status: "loading" });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    read().then(
      (value) => live && setLoad({ status: "ready", value }),
      () => live && setLoad({ status: "error" }),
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
export function usePackList(workspaceId: string) {
  return useStored<PackSummary[]>(async () => {
    await seedWorkspace(workspaceId);
    return getPackRepository().list(workspaceId);
  }, `list:${workspaceId}`);
}

/** The newest version of one pack on this device; `value` is null when it is not saved here. */
export function usePackRecord(workspaceId: string, packId: string) {
  return useStored<StoredPack | null>(async () => {
    await seedWorkspace(workspaceId);
    return getPackRepository().get(workspaceId, packId);
  }, `pack:${workspaceId}:${packId}`);
}
