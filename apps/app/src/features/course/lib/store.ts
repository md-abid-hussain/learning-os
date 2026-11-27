import type { Course, Unit } from "@learning-os/schema";
import { db, type CourseRow, type CourseTone } from "@/data/db";
import { removePackAudio } from "@/features/audio/lib/store";
import { clearMarks } from "@/features/tutor/lib/marks";

const TONES: CourseTone[] = ["device", "cloud", "warn"];

/** The earliest exam that has not passed, as epoch ms (9 am local on its date). */
export function nextExamAt(course: Pick<Course, "exams">, now: number): number | undefined {
  const times = course.exams
    .map((e) => {
      const [y, m, d] = e.date.split("-").map(Number);
      return new Date(y!, m! - 1, d!, 9).getTime();
    })
    .filter((t) => t >= now)
    .sort((a, b) => a - b);
  return times[0];
}

/** The row the rest of the app reads (Home, rail, library) for a course made from a syllabus. */
export function rowFor(course: Course, now: number, index = 0): CourseRow {
  const ready = course.units.filter((u) => u.status === "ready");
  const at = course.units.findIndex((u) => u.status !== "ready");
  const current = course.units[at] ?? course.units[0]!;
  return {
    id: course.id,
    title: course.title,
    tone: TONES[index % TONES.length]!,
    // The position of the unit shown, not a count: with units 1 and 6 built the next unit is 2, not 3.
    unitIndex: at >= 0 ? at + 1 : Math.min(course.units.length, ready.length + 1),
    unitCount: course.units.length,
    unitTitle: current.title,
    examAt: nextExamAt(course, now),
    cardsDue: 0,
    weakConcepts: [],
    updatedAt: now,
    course,
  };
}

/** Save the courses of a syllabus. A course with the same id is replaced. */
export async function saveCourses(courses: readonly Course[], now = Date.now()): Promise<void> {
  const existing = await db.courses.count();
  await db.courses.bulkPut(courses.map((c, i) => rowFor(c, now, existing + i)));
}

/** Change one unit of a stored course (its status, pack or error) and keep the summary fields in step. */
export async function updateUnit(courseId: string, unitId: string, patch: Partial<Unit>): Promise<Course | undefined> {
  return db.transaction("rw", db.courses, async () => {
    const row = await db.courses.get(courseId);
    if (!row?.course) return undefined;
    const now = Date.now();
    const course: Course = { ...row.course, updatedAt: now, units: row.course.units.map((u) => (u.id === unitId ? { ...u, ...patch } : u)) };
    await db.courses.put({ ...rowFor(course, now), tone: row.tone, cardsDue: row.cardsDue, weakConcepts: row.weakConcepts });
    return course;
  });
}

export async function deleteCourse(courseId: string): Promise<void> {
  const packs = await db.packs.where("courseId").equals(courseId).primaryKeys();
  await db.transaction("rw", db.courses, db.packs, async () => {
    await db.packs.bulkDelete(packs);
    await db.courses.delete(courseId);
  });
  // The course's tutor thread keeps its marks on this device (`tutor-marks:`); they go with the course.
  await clearMarks(`tutor-${courseId}`);
  // The units' saved audio goes with them, so deleted material is not left playable on a shared device.
  await Promise.all(packs.map((id) => removePackAudio(String(id), db.name)));
}
