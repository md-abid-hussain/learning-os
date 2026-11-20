import type { BuildState } from "./types";

/** Where build checkpoints live. The app supplies an IndexedDB one; tests use the in-memory one. */
export interface CheckpointStore {
  load(buildId: string): Promise<BuildState | undefined>;
  save(state: BuildState): Promise<void>;
  delete(buildId: string): Promise<void>;
  /** Builds that can still be resumed, newest first. */
  list(): Promise<{ buildId: string; title: string; status: BuildState["status"]; updatedAt: number }[]>;
}

/**
 * Keeps checkpoints in memory. It copies on the way in and out, which also proves the state is plain data
 * that survives structured cloning (and so IndexedDB).
 */
export function memoryCheckpointStore(): CheckpointStore {
  const states = new Map<string, BuildState>();
  return {
    load: async (id) => {
      const state = states.get(id);
      return state ? structuredClone(state) : undefined;
    },
    save: async (state) => void states.set(state.buildId, structuredClone(state)),
    delete: async (id) => void states.delete(id),
    list: async () =>
      [...states.values()]
        .map((s) => ({ buildId: s.buildId, title: s.options.title, status: s.status, updatedAt: s.updatedAt }))
        .sort((a, b) => b.updatedAt - a.updatedAt),
  };
}
