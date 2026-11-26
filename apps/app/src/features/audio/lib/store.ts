import Dexie, { type DexieOptions, type Table } from "dexie";
import type { AudioLine, AudioMode } from "@learning-os/schema";
import { activeDbName } from "@/data/device";

/**
 * Audio lessons on this device. A lesson is saved here when it is made (on the teacher's device) or first played (on a
 * learner's), and after that it plays with the network off. The small description and the audio file are kept in separate
 * tables, so listing a pack's lessons never reads their audio. Separate from the pack database for the same reason that one is
 * separate from the learner model's: neither can break the other's upgrade. Pack content is shared by the people of a
 * workspace and cached per device, like the packs themselves.
 */

/** What a lesson is, without its audio. */
export interface LessonMeta {
  workspaceId: string;
  packId: string;
  lessonId: string;
  conceptId: string;
  packVersion: number;
  mode: AudioMode;
  title: string;
  lines: AudioLine[];
  durationMs: number;
  /** Size of the audio file. */
  bytes: number;
  checksum: string;
  /** When it was made, in milliseconds. */
  createdAt: number;
  /** Which speech model spoke it, when known. */
  model?: string;
  /** True when this device made it and it has not been shared to the workspace (the pack has no home on the server, or sharing failed). */
  localOnly?: boolean;
}

export interface AudioStore {
  /** Save a lesson and its audio file, replacing the same lesson. */
  put(meta: LessonMeta, file: Uint8Array): Promise<void>;
  /** The lessons of a pack on this device, newest first, without their audio. */
  list(workspaceId: string, packId: string): Promise<LessonMeta[]>;
  /** The audio of one lesson, or null when it is not on this device. */
  file(workspaceId: string, packId: string, lessonId: string): Promise<Uint8Array | null>;
  /** Mark a lesson as shared (or not). */
  setLocalOnly(workspaceId: string, packId: string, lessonId: string, localOnly: boolean): Promise<void>;
  remove(workspaceId: string, packId: string, lessonId: string): Promise<void>;
  /** Everything of one pack, for when the pack is removed from this device. */
  removePack(workspaceId: string, packId: string): Promise<void>;
}

const keyOf = (workspaceId: string, packId: string, lessonId: string) => `${workspaceId}~${packId}~${lessonId}`;
const newestFirst = (a: LessonMeta, b: LessonMeta) => b.createdAt - a.createdAt || a.lessonId.localeCompare(b.lessonId);

export class MemoryAudioStore implements AudioStore {
  private readonly metas = new Map<string, LessonMeta>();
  private readonly files = new Map<string, Uint8Array>();

  async put(meta: LessonMeta, file: Uint8Array) {
    const key = keyOf(meta.workspaceId, meta.packId, meta.lessonId);
    this.metas.set(key, { ...meta });
    this.files.set(key, file.slice());
  }
  async list(workspaceId: string, packId: string) {
    return [...this.metas.values()].filter((m) => m.workspaceId === workspaceId && m.packId === packId).sort(newestFirst);
  }
  async file(workspaceId: string, packId: string, lessonId: string) {
    return this.files.get(keyOf(workspaceId, packId, lessonId))?.slice() ?? null;
  }
  async setLocalOnly(workspaceId: string, packId: string, lessonId: string, localOnly: boolean) {
    const key = keyOf(workspaceId, packId, lessonId);
    const meta = this.metas.get(key);
    if (meta) this.metas.set(key, { ...meta, localOnly });
  }
  async remove(workspaceId: string, packId: string, lessonId: string) {
    const key = keyOf(workspaceId, packId, lessonId);
    this.metas.delete(key);
    this.files.delete(key);
  }
  async removePack(workspaceId: string, packId: string) {
    for (const [key, meta] of [...this.metas]) {
      if (meta.workspaceId === workspaceId && meta.packId === packId) {
        this.metas.delete(key);
        this.files.delete(key);
      }
    }
  }
}

interface MetaRow extends LessonMeta {
  key: string;
}
interface FileRow {
  key: string;
  file: Uint8Array;
}

export class AudioDb extends Dexie {
  lessons!: Table<MetaRow, string>;
  files!: Table<FileRow, string>;

  constructor(name = "learning-os-audio", options?: DexieOptions) {
    super(name, options);
    this.version(1).stores({
      lessons: "key, [workspaceId+packId]",
      files: "key",
    });
  }
}

export class DexieAudioStore implements AudioStore {
  constructor(private readonly db: AudioDb) {}

  async put(meta: LessonMeta, file: Uint8Array) {
    const key = keyOf(meta.workspaceId, meta.packId, meta.lessonId);
    await this.db.transaction("rw", this.db.lessons, this.db.files, async () => {
      await this.db.lessons.put({ ...meta, key });
      await this.db.files.put({ key, file });
    });
  }
  async list(workspaceId: string, packId: string) {
    const rows = await this.db.lessons.where("[workspaceId+packId]").equals([workspaceId, packId]).toArray();
    // A damaged row is skipped, not shown.
    return rows
      .filter((r) => typeof r.lessonId === "string" && Array.isArray(r.lines) && typeof r.durationMs === "number")
      .map(({ key: _key, ...meta }) => meta as LessonMeta)
      .sort(newestFirst);
  }
  async file(workspaceId: string, packId: string, lessonId: string) {
    const row = await this.db.files.get(keyOf(workspaceId, packId, lessonId));
    // Read back as bytes whichever realm the browser made the array in (a damaged row is not bytes at all).
    return row && ArrayBuffer.isView(row.file) ? new Uint8Array(row.file.buffer, row.file.byteOffset, row.file.byteLength) : null;
  }
  async setLocalOnly(workspaceId: string, packId: string, lessonId: string, localOnly: boolean) {
    await this.db.lessons.update(keyOf(workspaceId, packId, lessonId), { localOnly });
  }
  async remove(workspaceId: string, packId: string, lessonId: string) {
    const key = keyOf(workspaceId, packId, lessonId);
    await this.db.transaction("rw", this.db.lessons, this.db.files, async () => {
      await this.db.lessons.delete(key);
      await this.db.files.delete(key);
    });
  }
  async removePack(workspaceId: string, packId: string) {
    await this.db.transaction("rw", this.db.lessons, this.db.files, async () => {
      const rows = await this.db.lessons.where("[workspaceId+packId]").equals([workspaceId, packId]).toArray();
      await this.db.lessons.bulkDelete(rows.map((r) => r.key));
      await this.db.files.bulkDelete(rows.map((r) => r.key));
    });
  }
}

let current: AudioStore | null = null;

/** The one audio cache of this device. Memory where the browser has no IndexedDB. */
export function getAudioStore(): AudioStore {
  current ??= typeof indexedDB === "undefined" ? new MemoryAudioStore() : new DexieAudioStore(new AudioDb(`${activeDbName()}-audio`));
  return current;
}

/** Tests swap the store. */
export function setAudioStore(next: AudioStore | null): void {
  current = next;
}

const otherStores = new Map<string, AudioStore>();

/**
 * The audio cache that belongs to one database (a person's own, or a group workspace's: `<database name>-audio`). The open one
 * is `getAudioStore()`; another workspace's is opened on its own, so a pack's audio is looked for where it was saved.
 */
export function audioStoreFor(dbName: string): AudioStore {
  if (dbName === activeDbName()) return getAudioStore();
  let store = otherStores.get(dbName);
  if (!store) {
    store = typeof indexedDB === "undefined" ? new MemoryAudioStore() : new DexieAudioStore(new AudioDb(`${dbName}-audio`));
    otherStores.set(dbName, store);
  }
  return store;
}

/**
 * A unit that is gone from this device takes its saved audio (lessons and overviews) with it, from the cache of the database the
 * unit lived in (`dbName`, the open one when left out). Never throws: a failure here must not hold up what deleted the unit.
 */
export async function removePackAudio(packId: string, dbName?: string): Promise<void> {
  try {
    await (dbName === undefined ? getAudioStore() : audioStoreFor(dbName)).removePack("device", packId);
  } catch {
    /* the audio stays until the next clean-up; nothing else depends on it */
  }
}
