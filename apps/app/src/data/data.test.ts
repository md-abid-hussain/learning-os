import { describe, expect, it } from "vitest";
import { LearningOsDB } from "./db";
import { daysUntil, deriveHome, pickNext } from "./home";
import linear from "../../../../samples/packs/linear-equations-argon.pack.json";
import linearHydrogen from "../../../../samples/packs/linear-equations-hydrogen.pack.json";
import gettysburg from "../../../../samples/packs/gettysburg-address-argon.pack.json";
import type { CourseRow } from "./db";
import { SEED_KEY, addSampleCourse, parseSeedPacks, planSeed, retireUnusedSamples, sampleCourses as listSamples } from "./seed";
import { getKv, setKv } from "./db";

const NOW = Date.UTC(2026, 10, 24);
const DAY = 86_400_000;

/** Test fixtures: courses as the learner model and syllabus flow will write them. Never shipped. */
const sampleCourses = (now: number): CourseRow[] => [
  { id: "operating-systems", title: "Operating Systems", tone: "device", unitIndex: 3, unitCount: 8, unitTitle: "Process scheduling", examAt: now + 9 * DAY, cardsDue: 12, weakConcepts: ["Round robin"], updatedAt: now },
  { id: "database-systems", title: "Database Systems", tone: "cloud", unitIndex: 2, unitCount: 8, unitTitle: "Normalisation", examAt: now + 21 * DAY, cardsDue: 4, weakConcepts: [], updatedAt: now - 1 },
];

describe("pickNext", () => {
  it("returns null with no courses", () => expect(pickNext([], NOW)).toBeNull());
  it("picks the soonest upcoming exam and counts whole days", () => {
    const next = pickNext(sampleCourses(NOW), NOW)!;
    expect(next.course.id).toBe("operating-systems");
    expect(next.daysToExam).toBe(9);
  });
  it("ignores past exams and falls back to most cards due", () => {
    const courses = sampleCourses(NOW).map((c) => ({ ...c, examAt: NOW - 1 }));
    const next = pickNext(courses, NOW)!;
    expect(next.course.id).toBe("operating-systems");
    expect(next.daysToExam).toBeUndefined();
  });
  it("daysUntil never goes negative", () => expect(daysUntil(NOW - 5, NOW)).toBe(0));
});

describe("deriveHome", () => {
  it("offers a revision quiz only when the exam is within two weeks", () => {
    const near = deriveHome(sampleCourses(NOW), [], NOW);
    expect(near.suggestions.map((s) => s.id)).toContain("revision-quiz");
    const far = deriveHome(sampleCourses(NOW).map((c) => ({ ...c, examAt: NOW + 60 * 86400000 })), [], NOW);
    expect(far.suggestions.map((s) => s.id)).not.toContain("revision-quiz");
  });
  it("lists only running or queued jobs and the extension captures", () => {
    const m = deriveHome(sampleCourses(NOW), [
      { id: "a", kind: "unit.build", params: {}, state: "running", progress: { done: 1, total: 5, label: "" }, where: "cloud", attempts: 1, createdAt: 1, updatedAt: 2 },
      { id: "b", kind: "suggest", params: {}, state: "done", progress: { done: 1, total: 1, label: "" }, where: "device", attempts: 1, createdAt: 1, updatedAt: 3 },
    ], NOW, 2);
    expect(m.running.map((j) => j.id)).toEqual(["a"]);
    expect(m.suggestions.some((s) => s.id === "captures")).toBe(true);
  });
  it("shows no suggestions and no next card for a brand-new empty device", () => {
    const m = deriveHome([], [], NOW);
    expect(m.next).toBeNull();
    expect(m.suggestions).toEqual([]);
  });
});

const source = { "/s/linear-equations-argon.pack.json": linear, "/s/linear-equations-hydrogen.pack.json": linearHydrogen, "/s/gettysburg-address-argon.pack.json": gettysburg, "/s/bad.pack.json": { nope: true } };

describe("seed", () => {
  it("parses real packs, skips invalid files and keeps the deeper build of a duplicate", () => {
    const packs = parseSeedPacks(source);
    expect(packs.map((p) => p.pack.id).sort()).toEqual(["gettysburg-address-argon", "linear-equations-argon"]);
  });
  it("makes one course per pack and groups named unit files into one course", () => {
    const plan = planSeed(parseSeedPacks(source), NOW);
    expect(plan.courses).toHaveLength(2);
    expect(plan.rows.every((r) => plan.courses.some((c) => c.id === r.courseId))).toBe(true);
    const grouped = planSeed([
      { file: "operating-systems.01-intro.pack.json", pack: parseSeedPacks(source)[0]!.pack },
      { file: "operating-systems.02-scheduling.pack.json", pack: parseSeedPacks(source)[1]!.pack },
    ], NOW);
    expect(grouped.courses).toHaveLength(1);
    expect(grouped.courses[0]).toMatchObject({ id: "operating-systems", title: "Operating systems", unitCount: 2 });
  });
  it("never shows a model tier in a title", () => {
    const plan = planSeed(parseSeedPacks(source), NOW);
    for (const text of [...plan.courses.map((c) => c.title), ...plan.rows.map((r) => r.title), ...plan.rows.map((r) => (r.pack as { title: string }).title)]) expect(text).not.toMatch(/argon|hydrogen/i);
  });
  it("a fresh device gets no samples; one is added on request, once, with no jobs", async () => {
    const database = new LearningOsDB("seed-fresh-test");
    expect(await retireUnusedSamples(database, undefined, source)).toEqual([]);
    expect(await database.courses.count()).toBe(0);
    expect(listSamples(source).map((c) => c.title)).toHaveLength(2);
    const id = await addSampleCourse(undefined, database, NOW, source);
    expect(id).not.toBeNull();
    expect(await addSampleCourse(id!, database, NOW, source)).toBe(id);
    expect(await database.courses.count()).toBe(1);
    expect(await database.packs.where("courseId").equals(id!).count()).toBe(1);
    expect(await database.jobs.count()).toBe(0);
    expect(await addSampleCourse("no-such-course", database, NOW, source)).toBeNull();
    // Later starts never add or remove it.
    expect(await retireUnusedSamples(database, undefined, source)).toEqual([]);
    expect(await database.courses.count()).toBe(1);
    await database.delete();
  });
  it("on a device seeded by an earlier build: removes samples nobody used, keeps one with progress (without the tier), and the learner's own course", async () => {
    const database = new LearningOsDB("seed-retire-test");
    const { courses, rows } = planSeed(parseSeedPacks(source), NOW);
    // As the old build stored them: titles with the tier.
    await database.courses.bulkPut(courses.map((c) => ({ ...c, title: `${c.title} (Argon)` })));
    await database.packs.bulkPut(rows.map((r) => ({ ...r, title: `${r.title} (Argon)`, pack: { ...(r.pack as object), title: `${r.title} (Argon)` } })));
    await database.courses.put({ id: "mine", title: "My course", tone: "device", unitIndex: 1, unitCount: 1, unitTitle: "x", cardsDue: 0, weakConcepts: [], updatedAt: NOW });
    await setKv(SEED_KEY, true, database);
    const studied = rows[0]!;
    const removed = await retireUnusedSamples(database, async ({ packIds }) => packIds.includes(studied.id), source);
    expect(removed).toEqual(courses.filter((c) => c.id !== studied.courseId).map((c) => c.id));
    const left = await database.courses.toArray();
    expect(left.map((c) => c.id).sort()).toEqual([studied.courseId, "mine"].sort());
    expect(left.find((c) => c.id === studied.courseId)!.title).not.toMatch(/argon/i);
    const pack = (await database.packs.get(studied.id))!;
    expect(pack.title).not.toMatch(/argon/i);
    expect((pack.pack as { title: string }).title).not.toMatch(/argon/i);
    expect(await database.packs.count()).toBe(1);
    expect(await getKv(SEED_KEY, false, database)).toBe(2);
    await database.delete();
  });
  it("keeps a sample the learner set an exam date on", async () => {
    const database = new LearningOsDB("seed-exam-test");
    const { courses, rows } = planSeed(parseSeedPacks(source), NOW);
    await database.courses.bulkPut(courses.map((c, i) => (i === 0 ? { ...c, examAt: NOW + DAY } : c)));
    await database.packs.bulkPut(rows);
    await setKv(SEED_KEY, true, database);
    expect(await retireUnusedSamples(database, undefined, source)).toEqual(courses.slice(1).map((c) => c.id));
    expect(await database.courses.get(courses[0]!.id)).toBeTruthy();
    await database.delete();
  });
  it("ships only learner-facing samples: no course built from this project's own planning documents", () => {
    // The bundled files, not a test source: what Home's "Try a sample course" offers.
    const shipped = listSamples();
    expect(shipped.map((c) => c.title).sort()).toEqual(["Gettysburg Address", "Linear equations"]);
    const text = JSON.stringify(parseSeedPacks(import.meta.glob("../../../../samples/**/*.pack.json", { eager: true, import: "default" })).map((p) => p.pack));
    expect(text).not.toMatch(/Learning OS|single builder|11-day|hackathon|the builder/i);
  });
  it("keeps a sample when it cannot tell whether it was used", async () => {
    const database = new LearningOsDB("seed-unsure-test");
    const { courses, rows } = planSeed(parseSeedPacks(source), NOW);
    await database.courses.bulkPut(courses);
    await database.packs.bulkPut(rows);
    await setKv(SEED_KEY, true, database);
    expect(await retireUnusedSamples(database, async () => { throw new Error("no store"); }, source)).toEqual([]);
    expect(await database.courses.count()).toBe(courses.length);
    await database.delete();
  });
});
