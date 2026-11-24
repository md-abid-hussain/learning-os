import type { BuildState } from "@learning-os/pack-builder";
import type { Course, Job, Message, Passage, Source, Thread } from "@learning-os/schema";
import Dexie, { type EntityTable } from "dexie";
import { activeDbName, BASE_DB } from "./device";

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
  /** The full course (units with their build status, exams, roadmap, build choices) when it was made from a syllabus. */
  course?: Course;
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

/**
 * The device database (IndexedDB through Dexie). Local first: this is where learner data lives before it syncs.
 *
 * How a package adds a table: add a new `db.version(n + 1).stores({ ... })` block below (never edit an earlier version),
 * declare the row type next to it, and export the typed table from `LearningOsDB`.
 */
export class LearningOsDB extends Dexie {
  kv!: EntityTable<KvRow, "key">;
  courses!: EntityTable<CourseRow, "id">;
  /** Background jobs (packages/jobs). Local only: the results (a unit pack, a source) are what sync. */
  jobs!: EntityTable<Job, "id">;
  /** Things the learner brought in (files, links, searches, notes). Their text becomes `passages`. */
  sources!: EntityTable<Source, "id">;
  passages!: EntityTable<Passage, "id">;
  /** A source's raw text between "added" and "chunked": removed once its passages are stored. */
  sourceTexts!: EntityTable<{ sourceId: string; text: string }, "sourceId">;
  /** Pack Builder checkpoints, so a unit build resumes from its last finished section after a reload. */
  builds!: EntityTable<BuildState, "buildId">;
  /** Tutor conversations: one per course (and one for everything). Private to this device and this person. */
  threads!: EntityTable<Thread, "id">;
  messages!: EntityTable<Message & { threadId: string; /** The Kernel task id of a tutor answer, so it can be run the other way. */ taskId?: string }, "id">;
  packs!: EntityTable<PackRow, "id">;

  constructor(name = BASE_DB) {
    super(name);
    this.version(1).stores({ kv: "key" });
    this.version(2).stores({ kv: "key", courses: "id, examAt, updatedAt", jobs: "id, status, updatedAt" });
    this.version(3).stores({ kv: "key", courses: "id, examAt, updatedAt", jobs: "id, status, updatedAt", packs: "id, courseId" });
    // The placeholder job rows of the first shell build are replaced by real jobs (packages/jobs).
    this.version(4)
      .stores({ kv: "key", courses: "id, examAt, updatedAt", jobs: "id, state, kind, parentId, updatedAt", packs: "id, courseId" })
      .upgrade((tx) => tx.table("jobs").clear());
    this.version(5).stores({
      kv: "key",
      courses: "id, examAt, updatedAt",
      jobs: "id, state, kind, parentId, updatedAt",
      packs: "id, courseId",
      sources: "id, kind, courseId, status, createdAt",
      passages: "id, sourceId, [sourceId+ord]",
      sourceTexts: "sourceId",
    });
    this.version(6).stores({
      kv: "key",
      courses: "id, examAt, updatedAt",
      jobs: "id, state, kind, parentId, updatedAt",
      packs: "id, courseId",
      sources: "id, kind, courseId, status, createdAt",
      passages: "id, sourceId, [sourceId+ord]",
      sourceTexts: "sourceId",
      builds: "buildId",
    });
    this.version(7).stores({
      kv: "key",
      courses: "id, examAt, updatedAt",
      jobs: "id, state, kind, parentId, updatedAt",
      packs: "id, courseId",
      sources: "id, kind, courseId, status, createdAt",
      passages: "id, sourceId, [sourceId+ord]",
      sourceTexts: "sourceId",
      builds: "buildId",
      threads: "id, courseId, updatedAt",
      messages: "id, threadId, createdAt",
    });
  }
}

export const db = new LearningOsDB(activeDbName());

export async function getKv<T>(key: string, fallback: T, database: LearningOsDB = db): Promise<T> {
  const row = await database.kv.get(key);
  return row ? (row.value as T) : fallback;
}

export async function setKv(key: string, value: unknown, database: LearningOsDB = db): Promise<void> {
  await database.kv.put({ key, value, updatedAt: Date.now() });
}
