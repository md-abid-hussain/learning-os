import type { BuildState } from "@learning-os/pack-builder";
import type { Course, Job, Message, Passage, Source, Thread } from "@learning-os/schema";
import Dexie, { type EntityTable } from "dexie";
import { activeDbName, activeWorkspaceId, BASE_DB, personDbName } from "./device";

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

export type NoteSource = "explanation" | "highlight" | "typed";

/**
 * A personal note or highlight. Private to this person: it syncs only to their own account (`users/{uid}/records`, kind
 * `note`), never to a workspace, and a guest's notes stay on this device. Titles are copied in when the note is made, so
 * a note still reads well after its unit is removed.
 */
export interface NoteRow {
  id: string;
  source: NoteSource;
  /** Markdown (with KaTeX maths). For a highlight, the learner's own words about it ("" until they add some). */
  text: string;
  /** The highlighted passage, as selected. */
  quote?: string;
  courseId?: string;
  courseTitle?: string;
  packId?: string;
  unitIndex?: number;
  unitTitle?: string;
  conceptId?: string;
  conceptTitle?: string;
  /** The reading level the passage was on, so "Open" shows the same words. */
  level?: "simple" | "standard" | "deep";
  /** Where a saved AI explanation ran. */
  ranOn?: "device" | "cloud";
  /** A "Draw this" drawing saved with the note: a validated visual envelope. */
  visual?: unknown;
  createdAt: number;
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
  /** Personal notes and highlights. Private to this person (see `NoteRow`). */
  notes!: EntityTable<NoteRow, "id">;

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
    this.version(8).stores({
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
      notes: "id, packId, conceptId, updatedAt",
    });
  }
}

export const db = new LearningOsDB(activeDbName());

/**
 * The person's own (Personal workspace) database, whichever workspace is open. Notes and highlights are private to the person and
 * sync to their own account, so they are always written here, not into a group workspace's database (which never syncs).
 */
export const personalDb: LearningOsDB = activeWorkspaceId() === null ? db : new LearningOsDB(personDbName());

export async function getKv<T>(key: string, fallback: T, database: LearningOsDB = db): Promise<T> {
  const row = await database.kv.get(key);
  return row ? (row.value as T) : fallback;
}

export async function setKv(key: string, value: unknown, database: LearningOsDB = db): Promise<void> {
  await database.kv.put({ key, value, updatedAt: Date.now() });
}
