import { PackSchema, type Pack } from "@learning-os/schema";
import { withoutModelTier } from "@/lib/modelTier";
import { getKv, setKv, db, type CourseRow, type LearningOsDB, type PackRow } from "./db";

/**
 * One kv key for the samples (kept under its first name: sign-in moves it with the data and does not count it as the guest's work).
 * `true`: the samples were seeded on the first run, as builds before Nov 28 did. `2`: samples are added only on request, and
 * any seeded sample nobody used has been removed.
 */
export const SEED_KEY = "seed.packs.v1";
export const SAMPLES_ON_REQUEST = 2;

/**
 * Every pack file under samples/ (built by the pack builder, so real content, not fixtures). When the seed content for the
 * semester lands in `samples/seed/`, it is picked up here with no code change: a file named `<course>.<NN>-<unit>.pack.json`
 * joins course `<course>` as unit NN; any other name is a one-unit course of its own.
 */
const files = import.meta.glob("../../../../samples/**/*.pack.json", { eager: true, import: "default" }) as Record<string, unknown>;

export interface SeedPack {
  /** The file name without its folder. */
  file: string;
  pack: Pack;
}

/** Parse and de-duplicate the pack files: invalid files are skipped, and when two files are builds of the same pack (an `-argon` and a `-hydrogen` id) the deeper build (argon) wins. */
export function parseSeedPacks(source: Record<string, unknown>): SeedPack[] {
  const byId = new Map<string, SeedPack>();
  for (const [path, json] of Object.entries(source)) {
    const parsed = PackSchema.safeParse(json);
    if (!parsed.success) continue;
    const file = path.split("/").pop()!;
    const key = parsed.data.id.replace(/-(argon|hydrogen)$/, "");
    const prior = byId.get(key);
    if (!prior || /argon/.test(file)) byId.set(key, { file, pack: parsed.data });
  }
  return [...byId.values()].sort((a, b) => a.file.localeCompare(b.file));
}

const NAMED = /^(?<course>[a-z0-9-]+)\.(?<n>\d{1,2})-(?<unit>[a-z0-9-]+)\.pack\.json$/;

/** Group seed packs into courses and units. Pure. */
export function planSeed(packs: readonly SeedPack[], now: number): { courses: CourseRow[]; rows: PackRow[] } {
  const groups = new Map<string, { title: string; units: { n: number; pack: Pack }[] }>();
  for (const { file, pack } of packs) {
    const m = NAMED.exec(file);
    const id = m?.groups ? m.groups.course! : pack.id;
    const n = m?.groups ? Number(m.groups.n) : 1;
    const clean = { ...pack, title: withoutModelTier(pack.title) };
    const g = groups.get(id) ?? { title: m?.groups ? titleCase(id) : clean.title, units: [] };
    g.units.push({ n, pack: clean });
    groups.set(id, g);
  }
  const courses: CourseRow[] = [];
  const rows: PackRow[] = [];
  let age = 0;
  for (const [courseId, g] of groups) {
    const units = g.units.sort((a, b) => a.n - b.n);
    units.forEach((u, i) => rows.push({ id: u.pack.id, courseId, unitIndex: i + 1, title: u.pack.title, pack: u.pack, updatedAt: now - age }));
    const first = units[0]!.pack;
    courses.push({
      id: courseId,
      title: g.title,
      tone: courses.length % 3 === 0 ? "device" : courses.length % 3 === 1 ? "cloud" : "warn",
      unitIndex: 1,
      unitCount: units.length,
      unitTitle: first.concepts[0]?.title ?? first.title,
      cardsDue: 0,
      weakConcepts: [],
      updatedAt: now - age,
    });
    age += 1;
  }
  return { courses, rows };
}

function titleCase(slug: string): string {
  return slug.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase());
}

/** The sample courses a learner can add, in the order Home offers them. */
export function sampleCourses(source: Record<string, unknown> = files): { id: string; title: string; units: number }[] {
  return planSeed(parseSeedPacks(source), 0).courses.map((c) => ({ id: c.id, title: c.title, units: c.unitCount }));
}

/**
 * "Try a sample course": put one bundled sample course (the first when no id is given) and its packs on this device. Does
 * nothing when it is already here. Returns the course id, or null when there is no such sample.
 */
export async function addSampleCourse(courseId?: string, database: LearningOsDB = db, now = Date.now(), source: Record<string, unknown> = files): Promise<string | null> {
  const { courses, rows } = planSeed(parseSeedPacks(source), now);
  const course = courseId ? courses.find((c) => c.id === courseId) : courses[0];
  if (!course) return null;
  await database.transaction("rw", database.courses, database.packs, async () => {
    if (await database.courses.get(course.id)) return;
    await database.courses.put({ ...course, updatedAt: now });
    await database.packs.bulkPut(rows.filter((r) => r.courseId === course.id).map((r) => ({ ...r, updatedAt: now })));
  });
  return course.id;
}

/** Whether a learner did anything with these packs: study events, notes, chats. Asked before a seeded sample is removed. */
export type UsedSample = (course: { id: string; packIds: string[] }) => Promise<boolean>;

/**
 * Run once per device, at start. Nothing is seeded any more (samples are added on request). On a device that was seeded by
 * an earlier build, each sample course nobody used (no study events, notes or chats) is removed; a sample with any progress is
 * kept, with the model tier taken out of its titles. Idempotent. Returns the ids of the removed courses.
 */
export async function retireUnusedSamples(database: LearningOsDB = db, used: UsedSample = async () => false, source: Record<string, unknown> = files): Promise<string[]> {
  const state = await getKv<unknown>(SEED_KEY, false, database);
  if (state === SAMPLES_ON_REQUEST) return [];
  // The first shell build seeded made-up placeholder courses and jobs under another key. They were never real: clear them once.
  if (await getKv("seed.sample.v1", false, database)) {
    await database.transaction("rw", database.courses, database.jobs, database.kv, async () => {
      await database.courses.clear();
      await database.jobs.clear();
      await database.kv.delete("seed.sample.v1");
    });
  }
  const removed: string[] = [];
  if (state) {
    const { courses, rows } = planSeed(parseSeedPacks(source), 0);
    for (const course of courses) {
      const packIds = rows.filter((r) => r.courseId === course.id).map((r) => r.id);
      const here = await database.courses.get(course.id);
      if (!here) continue;
      // An exam date is the learner's own input: the course is theirs now.
      if (here.examAt !== undefined || (await used({ id: course.id, packIds }).catch(() => true))) {
        // Kept: only its titles change.
        await database.transaction("rw", database.courses, database.packs, async () => {
          await database.courses.update(course.id, { title: withoutModelTier(here.title) });
          for (const row of await database.packs.where("courseId").equals(course.id).toArray()) {
            const pack = row.pack as { title?: unknown };
            const title = withoutModelTier(row.title);
            await database.packs.update(row.id, { title, pack: typeof pack?.title === "string" ? { ...pack, title: withoutModelTier(pack.title) } : row.pack });
          }
        });
        continue;
      }
      await database.transaction("rw", database.courses, database.packs, async () => {
        await database.courses.delete(course.id);
        await database.packs.bulkDelete(packIds);
      });
      removed.push(course.id);
    }
  }
  await setKv(SEED_KEY, SAMPLES_ON_REQUEST, database);
  return removed;
}

/** The ids of the bundled sample courses and packs. They are the same on every device, so they are never uploaded to an account. */
export function sampleIds(source: Record<string, unknown> = files): { courses: Set<string>; packs: Set<string> } {
  const { courses, rows } = planSeed(parseSeedPacks(source), 0);
  return { courses: new Set(courses.map((c) => c.id)), packs: new Set(rows.map((r) => r.id)) };
}
