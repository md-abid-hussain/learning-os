import Dexie, { type DexieOptions, type Table } from "dexie";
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

interface FlagRow {
  key: string;
}

/** The browser database for packs. Separate from the learner model's database, so neither can break the other's upgrade. */
export class PackDb extends Dexie {
  /** Full pack bodies. Read one at a time. */
  packs!: Table<StoredPack, [string, string, number]>;
  /** Small rows for lists, so the Library never reads every pack body. */
  summaries!: Table<PackSummary, [string, string, number]>;
  flags!: Table<FlagRow, string>;

  constructor(name = "learning-os-packs", options?: DexieOptions) {
    super(name, options);
    this.version(1).stores({
      packs: "[workspaceId+packId+version], [workspaceId+packId], workspaceId",
      summaries: "[workspaceId+packId+version], workspaceId",
      flags: "key",
    });
  }
}

export class DexiePackRepository implements PackRepository {
  constructor(private readonly db: PackDb) {}

  async list(workspaceId: string): Promise<PackSummary[]> {
    const rows = await this.db.summaries.where("workspaceId").equals(workspaceId).toArray();
    // A summary row is enough to pick the newest version of each pack. A damaged row is skipped, not shown.
    const newest = new Map<string, PackSummary>();
    for (const row of rows) {
      if (typeof row.title !== "string" || typeof row.packId !== "string" || typeof row.version !== "number") continue;
      const current = newest.get(row.packId);
      if (!current || row.version > current.version) newest.set(row.packId, row);
    }
    return [...newest.values()].sort((a, b) => a.title.localeCompare(b.title) || a.packId.localeCompare(b.packId));
  }

  async get(workspaceId: string, packId: string, version?: number): Promise<StoredPack | null> {
    if (version !== undefined) return readable(await this.db.packs.get([workspaceId, packId, version]));
    const versions = await this.db.packs.where("[workspaceId+packId]").equals([workspaceId, packId]).toArray();
    // The newest readable version wins; an unreadable newest row falls back to the one before it.
    for (const row of versions.sort((a, b) => b.version - a.version)) {
      const ok = readable(row);
      if (ok) return ok;
    }
    return null;
  }

  async save(workspaceId: string, pack: unknown, options?: SaveOptions): Promise<StoredPack> {
    const stored = toStored(workspaceId, pack, options);
    await this.db.transaction("rw", this.db.packs, this.db.summaries, async () => {
      await this.db.packs.put(stored);
      await this.db.summaries.put(summarise(stored));
    });
    return stored;
  }

  async delete(workspaceId: string, packId: string, version?: number): Promise<void> {
    await this.db.transaction("rw", this.db.packs, this.db.summaries, async () => {
      if (version !== undefined) {
        await this.db.packs.delete([workspaceId, packId, version]);
        await this.db.summaries.delete([workspaceId, packId, version]);
        return;
      }
      await this.db.packs.where("[workspaceId+packId]").equals([workspaceId, packId]).delete();
      await this.db.summaries.where("workspaceId").equals(workspaceId).and((row) => row.packId === packId).delete();
    });
  }

  async getFlag(key: string): Promise<boolean> {
    return (await this.db.flags.get(key)) !== undefined;
  }

  async setFlag(key: string): Promise<void> {
    await this.db.flags.put({ key });
  }
}

export function openPackRepository(name?: string, options?: DexieOptions): DexiePackRepository {
  return new DexiePackRepository(new PackDb(name, options));
}

// Re-exported so a test can build the same list a repository returns.
export { newestSummaries };
