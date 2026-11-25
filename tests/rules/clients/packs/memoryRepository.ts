import {
  newestSummaries,
  readable,
  summarise,
  toStored,
  type PackRepository,
  type PackSummary,
  type SaveOptions,
  type StoredPack,
} from "./repository";

/** A repository that lives in memory: for tests and screens that have no IndexedDB. */
export class MemoryPackRepository implements PackRepository {
  private readonly rows = new Map<string, StoredPack>();
  private readonly flags = new Set<string>();

  private static key(workspaceId: string, packId: string, version: number): string {
    return `${workspaceId}\u0000${packId}\u0000${version}`;
  }

  async list(workspaceId: string): Promise<PackSummary[]> {
    return newestSummaries([...this.rows.values()].filter((r) => r.workspaceId === workspaceId));
  }

  async get(workspaceId: string, packId: string, version?: number): Promise<StoredPack | null> {
    if (version !== undefined) return readable(this.rows.get(MemoryPackRepository.key(workspaceId, packId, version)));
    const versions = [...this.rows.values()].filter((r) => r.workspaceId === workspaceId && r.packId === packId);
    for (const row of versions.sort((a, b) => b.version - a.version)) {
      const ok = readable(row);
      if (ok) return ok;
    }
    return null;
  }

  async save(workspaceId: string, pack: unknown, options?: SaveOptions): Promise<StoredPack> {
    const stored = toStored(workspaceId, pack, options);
    this.rows.set(MemoryPackRepository.key(workspaceId, stored.packId, stored.version), stored);
    return stored;
  }

  async delete(workspaceId: string, packId: string, version?: number): Promise<void> {
    for (const row of [...this.rows.values()]) {
      if (row.workspaceId === workspaceId && row.packId === packId && (version === undefined || row.version === version)) {
        this.rows.delete(MemoryPackRepository.key(workspaceId, packId, row.version));
      }
    }
  }

  async getFlag(key: string): Promise<boolean> {
    return this.flags.has(key);
  }

  async setFlag(key: string): Promise<void> {
    this.flags.add(key);
  }

  /** Summaries of everything stored, for assertions. */
  summaries(): PackSummary[] {
    return [...this.rows.values()].map(summarise);
  }
}
