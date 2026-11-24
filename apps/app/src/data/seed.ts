import { PackSchema, type Pack } from "@learning-os/schema";
import { getKv, setKv, db, type CourseRow, type LearningOsDB, type PackRow } from "./db";

const SEED_KEY = "seed.packs.v1";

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
    const g = groups.get(id) ?? { title: m?.groups ? titleCase(id) : pack.title.replace(/\s*\((argon|hydrogen)\)\s*$/i, ""), units: [] };
    g.units.push({ n, pack });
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

/** First run: put the sample packs on this device so Home is never empty. Idempotent: runs once per device. Seeds no jobs. */
export async function seedIfEmpty(database: LearningOsDB = db, now = Date.now(), source: Record<string, unknown> = files): Promise<boolean> {
  if (await getKv(SEED_KEY, false, database)) return false;
  // The first shell build seeded made-up placeholder courses and jobs under another key. They were never real: clear them once.
  if (await getKv("seed.sample.v1", false, database)) {
    await database.transaction("rw", database.courses, database.jobs, database.kv, async () => {
      await database.courses.clear();
      await database.jobs.clear();
      await database.kv.delete("seed.sample.v1");
    });
  }
  const { courses, rows } = planSeed(parseSeedPacks(source), now);
  await database.transaction("rw", database.courses, database.packs, database.kv, async () => {
    if ((await database.courses.count()) === 0) {
      await database.courses.bulkPut(courses);
      await database.packs.bulkPut(rows);
    }
    await setKv(SEED_KEY, true, database);
  });
  return true;
}

/** The ids of the bundled sample courses and packs. They are the same on every device, so they are never uploaded to an account. */
export function sampleIds(source: Record<string, unknown> = files): { courses: Set<string>; packs: Set<string> } {
  const { courses, rows } = planSeed(parseSeedPacks(source), 0);
  return { courses: new Set(courses.map((c) => c.id)), packs: new Set(rows.map((r) => r.id)) };
}
