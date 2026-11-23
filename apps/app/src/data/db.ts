import Dexie, { type EntityTable } from "dexie";

/** A small key/value store for settings and flags that are not worth their own table. */
export interface KvRow {
  key: string;
  value: unknown;
  updatedAt: number;
}

/**
 * The device database (IndexedDB through Dexie). Local first: this is where learner data lives before it syncs.
 *
 * How a package adds a table: add a new `db.version(n + 1).stores({ ... })` block below (never edit an earlier version),
 * declare the row type next to it, and export the typed table from `LearningOsDB`. Table ownership follows the build plan:
 * P12 owns sync record types, each feature package owns its own tables.
 */
export class LearningOsDB extends Dexie {
  kv!: EntityTable<KvRow, "key">;

  constructor(name = "learning-os-app") {
    super(name);
    this.version(1).stores({
      kv: "key",
    });
  }
}

export const db = new LearningOsDB();

export async function getKv<T>(key: string, fallback: T, database: LearningOsDB = db): Promise<T> {
  const row = await database.kv.get(key);
  return row ? (row.value as T) : fallback;
}

export async function setKv(key: string, value: unknown, database: LearningOsDB = db): Promise<void> {
  await database.kv.put({ key, value, updatedAt: Date.now() });
}
