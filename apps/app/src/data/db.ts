import Dexie, { type EntityTable } from "dexie";

/** A small key/value store for settings and flags that are not worth their own table. */
export interface KvRow {
  key: string;
  value: unknown;
  updatedAt: number;
}

export type RouteKind = "device" | "cloud";
export type CourseTone = "device" | "cloud" | "warn";

/**
 * A course on this device. Interim shape for the shell and Home: P3 (syllabus to course) and P12 (sync) own the real
 * course documents (packages/schema); when those land, this table becomes a projection of them.
 */
export interface CourseRow {
  id: string;
  title: string;
  tone: CourseTone;
  /** Where the learner is: 1-based index of the current unit and how many there are. */
  unitIndex: number;
  unitCount: number;
  unitTitle: string;
  /** Epoch ms of the exam, if the syllabus gave one. */
  examAt?: number;
  /** Flashcards due today and concepts the learner model marks weak (P7a and P7b keep these current). */
  cardsDue: number;
  weakConcepts: string[];
  updatedAt: number;
}

/** A study pack on this device: the immutable pack JSON from the pack builder (or the seed), keyed by pack id. */
export interface PackRow {
  id: string;
  courseId: string;
  /** Position of this pack's unit in its course, 1-based. */
  unitIndex: number;
  title: string;
  /** The validated `Pack` (packages/schema). */
  pack: unknown;
  updatedAt: number;
}

export type JobStatus = "queued" | "running" | "done" | "failed";

/** A background job as the tray shows it. P1 (packages/jobs) owns the runtime; it writes these rows. */
export interface JobRow {
  id: string;
  title: string;
  route: RouteKind;
  status: JobStatus;
  /** 0 to 1. */
  progress: number;
  courseId?: string;
  updatedAt: number;
}

/**
 * The device database (IndexedDB through Dexie). Local first: this is where learner data lives before it syncs.
 *
 * How a package adds a table: add a new `db.version(n + 1).stores({ ... })` block below (never edit an earlier version),
 * declare the row type next to it, and export the typed table from `LearningOsDB`.
 */
export class LearningOsDB extends Dexie {
  kv!: EntityTable<KvRow, "key">;
  courses!: EntityTable<CourseRow, "id">;
  jobs!: EntityTable<JobRow, "id">;
  packs!: EntityTable<PackRow, "id">;

  constructor(name = "learning-os-app") {
    super(name);
    this.version(1).stores({ kv: "key" });
    this.version(2).stores({ kv: "key", courses: "id, examAt, updatedAt", jobs: "id, status, updatedAt" });
    this.version(3).stores({ kv: "key", courses: "id, examAt, updatedAt", jobs: "id, status, updatedAt", packs: "id, courseId" });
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
