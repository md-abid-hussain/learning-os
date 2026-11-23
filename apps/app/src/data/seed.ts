import { getKv, setKv, db, type CourseRow, type JobRow, type LearningOsDB } from "./db";

const DAY = 24 * 60 * 60 * 1000;
const SEED_KEY = "seed.sample.v1";

/**
 * First-run sample content so the first screen is never empty (product-spec §3.1). Placeholder until P13a ships the real
 * seeded courses built with the paid models; P2 then replaces this with loading that seed. Idempotent: runs once per device.
 */
export function sampleCourses(now: number): CourseRow[] {
  return [
    { id: "operating-systems", title: "Operating Systems", tone: "device", unitIndex: 3, unitCount: 8, unitTitle: "Process scheduling", examAt: now + 9 * DAY, cardsDue: 12, weakConcepts: ["Round robin"], updatedAt: now },
    { id: "database-systems", title: "Database Systems", tone: "cloud", unitIndex: 2, unitCount: 8, unitTitle: "Normalisation", examAt: now + 21 * DAY, cardsDue: 4, weakConcepts: [], updatedAt: now - 1 },
    { id: "computer-networks", title: "Computer Networks", tone: "warn", unitIndex: 4, unitCount: 8, unitTitle: "Transport layer", examAt: now + 30 * DAY, cardsDue: 0, weakConcepts: ["Congestion control"], updatedAt: now - 2 },
  ];
}

export function sampleJobs(now: number): JobRow[] {
  return [
    { id: "job-cn-unit4", title: "Computer Networks · unit 4 of 8", route: "cloud", status: "running", progress: 0.5, courseId: "computer-networks", updatedAt: now },
    { id: "job-index", title: "Indexing 3 sources", route: "device", status: "running", progress: 0.8, updatedAt: now - 1 },
  ];
}

export async function seedIfEmpty(database: LearningOsDB = db, now = Date.now()): Promise<boolean> {
  if (await getKv(SEED_KEY, false, database)) return false;
  await database.transaction("rw", database.courses, database.jobs, database.kv, async () => {
    if ((await database.courses.count()) === 0) await database.courses.bulkPut(sampleCourses(now));
    if ((await database.jobs.count()) === 0) await database.jobs.bulkPut(sampleJobs(now));
    await setKv(SEED_KEY, true, database);
  });
  return true;
}
