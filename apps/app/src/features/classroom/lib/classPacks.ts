import type { Firestore } from "firebase/firestore";
import type { Pack } from "@learning-os/schema";
import { db as device, getKv, setKv, type CourseRow, type PackRow } from "@/data/db";
import { downloadPack, packChecksum, publishPack, type PackRepository } from "./cloudStore";
import { assignPack, type AssignmentRow } from "./assignments";
import { everyoneBatch } from "./classes";
import { rememberClassPack } from "./classPackRegistry";
import type { Person } from "./groups";
import { GroupError } from "./groups";
import { getDoc, doc } from "firebase/firestore";

/*
 * Moving unit packs between a person's device and a class. A teacher's course lives on their device (Dexie); assigning a unit
 * publishes that pack to the class workspace (the existing pack store: chunks, checksums, a published version) and writes an
 * assignment for the class's "Everyone" batch. A learner downloads the assigned packs into one course called after the class.
 */

export const classCourseId = (classId: string) => `class-${classId}`;
const versionKey = (packId: string) => `classpack.version.${packId}`;

/** The teacher's side: reads the pack from the device. Saving back is a no-op: the course on the device stays as it is. */
export const publisherRepo: PackRepository = {
  async get(_workspaceId, packId) {
    const row = await device.packs.get(packId);
    return row ? { pack: row.pack as Pack, version: 1, origin: "local" } : null;
  },
  async save() {},
  async delete() {},
};

/** The learner's side: downloaded packs go into the class's own course and carry the version they came from. */
export function learnerRepo(classId: string): PackRepository {
  return {
    async list() {
      const rows = await device.packs.toArray();
      const versions = await Promise.all(rows.map((row) => getKv<number>(versionKey(row.id), 0)));
      return rows.map((row, i) => ({ packId: row.id, version: versions[i] ?? 0, origin: row.courseId === classCourseId(classId) ? ("cloud" as const) : ("local" as const) }));
    },
    async get(_workspaceId, packId) {
      const row = await device.packs.get(packId);
      if (!row) return null;
      const version = await getKv<number>(versionKey(packId), 0);
      return { pack: row.pack as Pack, version, origin: row.courseId === classCourseId(classId) ? "cloud" : "local" };
    },
    async save(_workspaceId, pack, options) {
      const p = pack as Pack;
      const courseId = classCourseId(classId);
      const prior = await device.packs.get(p.id);
      const count = await device.packs.where("courseId").equals(courseId).count();
      await device.packs.put({ id: p.id, courseId, unitIndex: prior?.unitIndex ?? count + 1, title: p.title, pack: p, updatedAt: Date.now() } satisfies PackRow);
      await setKv(versionKey(p.id), options?.version ?? 1);
    },
    async delete() {},
  };
}

/** Make sure the learner has a course for the class, with the right number of units. */
export async function ensureClassCourse(classId: string, className: string): Promise<void> {
  const courseId = classCourseId(classId);
  const packs = (await device.packs.where("courseId").equals(courseId).toArray()).sort((a, b) => a.unitIndex - b.unitIndex);
  if (packs.length === 0) return;
  const prior = await device.courses.get(courseId);
  const row: CourseRow = {
    id: courseId,
    title: className,
    tone: "cloud",
    unitIndex: prior?.unitIndex ?? 1,
    unitCount: packs.length,
    unitTitle: packs[Math.min((prior?.unitIndex ?? 1) - 1, packs.length - 1)]!.title,
    cardsDue: prior?.cardsDue ?? 0,
    weakConcepts: prior?.weakConcepts ?? [],
    updatedAt: Date.now(),
  };
  await device.courses.put(row);
}

/** A unit pack on this device that can be assigned. */
export interface Assignable {
  packId: string;
  title: string;
  courseId: string;
  courseTitle: string;
  unitIndex: number;
}

/** Built units of the person's own courses (not ones that came from a class). */
export async function listAssignable(): Promise<Assignable[]> {
  const [courses, packs] = await Promise.all([device.courses.toArray(), device.packs.toArray()]);
  const title = new Map(courses.map((c) => [c.id, c.title]));
  return packs
    .filter((p) => !p.courseId.startsWith("class-") && title.has(p.courseId))
    .map((p) => ({ packId: p.id, title: p.title, courseId: p.courseId, courseTitle: title.get(p.courseId)!, unitIndex: p.unitIndex }))
    .sort((a, b) => a.courseTitle.localeCompare(b.courseTitle) || a.unitIndex - b.unitIndex);
}

/**
 * The version of a unit published to the class that matches the copy on this device. A unit published before and changed since
 * is published again as a new version, so a test or assignment never names a version whose questions differ from what the
 * teacher sees.
 */
export async function publishUnit(db: Firestore, person: Person, classId: string, packId: string, batchId: string): Promise<number> {
  const remote = await getDoc(doc(db, "workspaces", classId, "packs", packId)).catch(() => null);
  const version = remote?.exists() ? Number(remote.get("currentVersion") ?? 0) : 0;
  if (version >= 1) {
    const [published, local] = await Promise.all([getDoc(doc(db, "workspaces", classId, "packs", packId, "versions", String(version))).catch(() => null), publisherRepo.get(classId, packId)]);
    if (!local || !published?.exists() || published.get("checksum") === (await packChecksum(local.pack))) return version;
  }
  return (await publishPack({ db, uid: person.uid, repo: publisherRepo }, classId, packId, { batchIds: [batchId] }).catch(rethrow)).version;
}

/**
 * Assign units to the whole class: publish each one that is not on the server yet (to the "Everyone" batch), then write its
 * assignment with an optional due date. Returns how many were assigned. One failure stops the rest and is thrown.
 */
export async function assignUnits(db: Firestore, person: Person, classId: string, packIds: string[], dueAt?: number): Promise<number> {
  const batch = await everyoneBatch(db, classId);
  if (!batch) throw new GroupError("invalid");
  let done = 0;
  for (const packId of packIds) {
    const version = await publishUnit(db, person, classId, packId, batch.id);
    await assignPack(db, person, classId, { packId, version, batchIds: [batch.id], dueAt });
    done += 1;
  }
  return done;
}

function rethrow(error: unknown): never {
  const code = (error as { code?: string }).code;
  throw new GroupError(code === "denied" ? "denied" : code === "invalid" ? "invalid" : "offline", { cause: error });
}

/** Learner: download every assigned pack that is new or newer than the copy on this device. Returns the titles that arrived. */
export async function pullAssigned(db: Firestore, uid: string, classId: string, className: string, rows: AssignmentRow[]): Promise<{ added: number; failed: number }> {
  const repo = learnerRepo(classId);
  let added = 0;
  let failed = 0;
  for (const a of rows) {
    const have = await repo.get(classId, a.packId);
    // Progress on this unit goes to this class, whether it was downloaded now or the person already had a copy.
    rememberClassPack(uid, a.packId, classId);
    // A unit the person already has on this device (their own copy of the same pack) is used as it is: nothing to download.
    if (have && (have.origin !== "cloud" || have.version >= a.version)) continue;
    try {
      await downloadPack({ db, uid, repo }, classId, a.packId, a.version);
      added += 1;
    } catch (e) {
      failed += 1;
    }
  }
  await ensureClassCourse(classId, className);
  return { added, failed };
}

/** The titles of published packs in the class, by id. A pack that cannot be read is left out. */
export async function packTitles(db: Firestore, classId: string, packIds: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  await Promise.all(
    [...new Set(packIds)].map(async (id) => {
      const snap = await getDoc(doc(db, "workspaces", classId, "packs", id)).catch(() => null);
      if (snap?.exists()) out[id] = String(snap.get("title") ?? id);
    }),
  );
  return out;
}
