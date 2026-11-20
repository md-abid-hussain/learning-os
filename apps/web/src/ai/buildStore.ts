import type { BuildState, CheckpointStore, SourceInput } from "@learning-os/pack-builder";

/**
 * Pack Builder checkpoints and sources in IndexedDB, so a build survives a reload. The checkpoint holds no source bytes
 * (they can be tens of megabytes), so the sources are kept next to it and handed back to `resume()`.
 * Developer tool storage: a signed-in feature would scope this by user and workspace.
 */
const DB_NAME = "learning-os-pack-builder";
const BUILDS = "builds";
const SOURCES = "sources";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(BUILDS, { keyPath: "buildId" });
      request.result.createObjectStore(SOURCES);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function tx<T>(store: string, mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = run(db.transaction(store, mode).objectStore(store));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

export const indexedDbCheckpointStore: CheckpointStore = {
  load: async (id) => (await tx<BuildState | undefined>(BUILDS, "readonly", (s) => s.get(id))) ?? undefined,
  save: async (state) => void (await tx(BUILDS, "readwrite", (s) => s.put(state))),
  delete: async (id) => {
    await tx(BUILDS, "readwrite", (s) => s.delete(id));
    await tx(SOURCES, "readwrite", (s) => s.delete(id));
  },
  list: async () => {
    const all = await tx<BuildState[]>(BUILDS, "readonly", (s) => s.getAll());
    return all.map((s) => ({ buildId: s.buildId, title: s.options.title, status: s.status, updatedAt: s.updatedAt })).sort((a, b) => b.updatedAt - a.updatedAt);
  },
};

export const saveSources = (buildId: string, sources: SourceInput[]) => tx(SOURCES, "readwrite", (s) => s.put(sources, buildId)).then(() => undefined);
export const loadSources = (buildId: string) => tx<SourceInput[] | undefined>(SOURCES, "readonly", (s) => s.get(buildId));
