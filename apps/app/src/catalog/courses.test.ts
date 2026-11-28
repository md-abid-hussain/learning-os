import { describe, expect, it } from "vitest";
import { catalogCourseKey, catalogCourseWords, catalogKey, catalogQuotaDay, CATALOG_COURSE_LIMITS, CourseSchema } from "@learning-os/schema";
import { createCatalogStore, type CatalogIO } from "./store";
import { draftFromCatalogCourse, findCatalogCourses, listCatalogCourses, getCatalogCourse, outlineOf, parseCatalogCourse, publishCatalogCourse, type CatalogCourseIO } from "./courses";
import { toCourse } from "@/features/course/lib/syllabus";

const NOW = { toMillis: () => 1 };

/** A shared in-memory Firestore: courses (with the find query) and the topic index the readiness reads. */
function world() {
  const docs = new Map<string, Record<string, unknown>>();
  const courseIO = (uid: string | null = "gus"): CatalogCourseIO => ({
    uid: () => uid,
    get: async (path) => docs.get(path) ?? null,
    async find(field, value, max) {
      return [...docs.entries()]
        .filter(([p, d]) => p.startsWith("catalogCourses/") && (field === "words" ? (d.words as string[]).includes(value) : d.subjectKey === value))
        .slice(0, max)
        .map(([p, d]) => ({ id: p.slice("catalogCourses/".length), data: d }));
    },
    async list(max) {
      return [...docs.entries()].filter(([p]) => p.startsWith("catalogCourses/")).slice(0, max).map(([p, d]) => ({ id: p.slice("catalogCourses/".length), data: d }));
    },
    async commitCourse({ key, course, quota }) {
      if (docs.has(`catalogCourses/${key}`)) throw new Error("permission-denied");
      docs.set(`catalogCourses/${key}`, course);
      docs.set(`catalogCourseQuota/${uid}`, quota);
    },
    now: () => NOW,
  });
  const topicIO: CatalogIO = { uid: () => "gus", get: async (p) => docs.get(p) ?? null, commitPublish: async () => undefined, setReport: async () => undefined, now: () => NOW };
  return { docs, courseIO, store: createCatalogStore(topicIO) };
}

const outline = { units: [{ title: "Black-box testing", topics: ["Equivalence partitioning", "Boundary value analysis"] }, { title: "White-box testing", topics: ["Statement coverage", "Branch coverage"] }] };
const input = { title: "Software testing", level: "beginner" as const, language: "en", origin: "web" as const, outline };

/** Topics of "Software testing" already in the topic catalog. */
function indexTopics(docs: Map<string, Record<string, unknown>>, titles: string[]) {
  const entries = Object.fromEntries(titles.map((t) => [catalogKey({ subject: "Software testing", title: t, level: "beginner", language: "en" }), t]));
  docs.set("catalogIndex/software-testing", { subject: "Software testing", entries, lastKey: Object.keys(entries)[0], updatedAt: NOW });
}

describe("publishing a catalog course", () => {
  it("a course from the web is published once, with titles only", async () => {
    const w = world();
    expect(await publishCatalogCourse(w.courseIO(), input)).toBe("published");
    const doc = w.docs.get(`catalogCourses/${catalogCourseKey(input)}`)!;
    expect(doc).toMatchObject({ title: "Software testing", subjectKey: "software-testing", unitCount: 2, topicCount: 4, origin: "web", words: ["software", "testing"] });
    expect(JSON.parse(String(doc.body))).toEqual(outline);
    expect(await publishCatalogCourse(w.courseIO("liam"), input)).toBe("exists");
  });

  it("a pasted or uploaded syllabus, or a guest that is not signed in, publishes nothing", async () => {
    const w = world();
    expect(await publishCatalogCourse(w.courseIO(), { ...input, origin: "pasted" })).toBe("skipped");
    expect(await publishCatalogCourse(w.courseIO(), { ...input, origin: "file" })).toBe("skipped");
    expect(await publishCatalogCourse(w.courseIO(null), input)).toBe("skipped");
    expect(w.docs.size).toBe(0);
  });

  it("several courses published at once each get their own count (one at a time)", async () => {
    const w = world();
    const strict = { ...w.courseIO(), async commitCourse(x: { key: string; course: Record<string, unknown>; quota: Record<string, unknown> }) {
      const before = w.docs.get("catalogCourseQuota/gus") as { count: number } | undefined;
      await new Promise((r) => setTimeout(r, 5));
      if ((x.quota as { count: number }).count !== (before?.count ?? 0) + 1) throw new Error("permission-denied");
      w.docs.set(`catalogCourses/${x.key}`, x.course);
      w.docs.set("catalogCourseQuota/gus", x.quota);
    } };
    const results = await Promise.all([publishCatalogCourse(strict, input), publishCatalogCourse(strict, { ...input, title: "Linear algebra" })]);
    expect(results).toEqual(["published", "published"]);
  });

  it("stops at the daily cap", async () => {
    const w = world();
    w.docs.set("catalogCourseQuota/gus", { day: catalogQuotaDay(new Date()), count: CATALOG_COURSE_LIMITS.perDay, lastKey: "x", updatedAt: NOW });
    expect(await publishCatalogCourse(w.courseIO(), input)).toBe("capped");
  });

  it("the outline of a learner's course keeps included topics only", () => {
    const o = outlineOf({ units: [{ id: "u1", title: "A", order: 0, status: "outline", topics: [{ id: "t1", title: "x" }, { id: "t2", title: "y", included: false }] }] });
    expect(o).toEqual({ units: [{ title: "A", topics: ["x"] }] });
  });
});

describe("finding catalog courses", () => {
  it("by subject or a word, with N of M units ready", async () => {
    const w = world();
    await publishCatalogCourse(w.courseIO(), input);
    await publishCatalogCourse(w.courseIO(), { ...input, title: "Linear algebra", outline: { units: [{ title: "Vectors", topics: ["Dot product"] }] } });
    indexTopics(w.docs, ["Statement coverage", "Branch coverage", "Equivalence partitioning"]);
    const found = await findCatalogCourses(w.courseIO(), w.store, "testing");
    expect(found.map((c) => c.title)).toEqual(["Software testing"]);
    expect(found[0]).toMatchObject({ unitCount: 2, readyUnits: 1, readyTopics: 3 });
    expect((await findCatalogCourses(w.courseIO(), w.store, "Software Testing"))[0]?.title).toBe("Software testing");
    expect(await findCatalogCourses(w.courseIO(), w.store, "testing algebra")).toEqual([]);
    expect(await findCatalogCourses(w.courseIO(), w.store, "  ")).toEqual([]);
  });

  it("a course that does not validate, or whose key does not match it, is left out", async () => {
    const w = world();
    await publishCatalogCourse(w.courseIO(), input);
    const key = catalogCourseKey(input);
    expect(parseCatalogCourse(key, { ...w.docs.get(`catalogCourses/${key}`), body: "not json" })).toBeNull();
    expect(parseCatalogCourse(key, { ...w.docs.get(`catalogCourses/${key}`), body: JSON.stringify({ units: [] }) })).toBeNull();
    expect(parseCatalogCourse("other~beginner~en", w.docs.get(`catalogCourses/${key}`))).toBeNull();
    expect(parseCatalogCourse(key, { ...w.docs.get(`catalogCourses/${key}`), words: ["NOT OK"] })).toBeNull();
    expect(await getCatalogCourse(w.courseIO(), w.store, "missing~beginner~en")).toBeNull();
  });

  it("the first page lists courses without a term, most ready first", async () => {
    const w = world();
    await publishCatalogCourse(w.courseIO(), { ...input, title: "Linear algebra", outline: { units: [{ title: "Vectors", topics: ["Dot product"] }] } });
    await publishCatalogCourse(w.courseIO(), input);
    indexTopics(w.docs, ["Statement coverage", "Branch coverage"]);
    expect((await listCatalogCourses(w.courseIO(), w.store)).map((c) => c.title)).toEqual(["Software testing", "Linear algebra"]);
  });

  it("an unreachable catalog finds nothing instead of failing", async () => {
    const w = world();
    const io = { ...w.courseIO(), find: async () => Promise.reject(new Error("offline")) };
    expect(await findCatalogCourses(io, w.store, "testing")).toEqual([]);
  });
});

describe("using a catalog course", () => {
  it("becomes a draft for the topic picker, every topic included, and a valid course once added", async () => {
    const w = world();
    await publishCatalogCourse(w.courseIO(), { ...input, outline: { units: [...outline.units, { title: "Black-box testing", topics: ["Decision tables"] }] } });
    const course = (await getCatalogCourse(w.courseIO(), w.store, catalogCourseKey(input)))!;
    const draft = draftFromCatalogCourse(course);
    expect(draft).toMatchObject({ title: "Software testing", level: "beginner", language: "en" });
    expect(draft.units.map((u) => u.id)).toEqual(["u-black-box-testing", "u-white-box-testing", "u-black-box-testing-2"]);
    expect(draft.units[0]!.topics.map((t) => t.title)).toEqual(["Equivalence partitioning", "Boundary value analysis"]);
    expect(CourseSchema.safeParse(toCourse(draft, 1, { where: "cloud", auto: true, enrichWithWeb: false })).success).toBe(true);
  });

  it("unit ids stay unique whatever the titles", () => {
    const draft = draftFromCatalogCourse({ key: "k~beginner~en", title: "T", level: "beginner", language: "en", unitCount: 3, topicCount: 0, outline: { units: [{ title: "Intro", topics: [] }, { title: "Intro", topics: [] }, { title: "Intro 2", topics: [] }] } });
    expect(new Set(draft.units.map((u) => u.id)).size).toBe(3);
  });

  it("the search words of a title", () => {
    expect(catalogCourseWords("C++ for Data Science: an intro")).toEqual(["plus", "for", "data", "science", "an", "intro"]);
  });
});

describe("a catalog course's picture", () => {
  it("is the first ready topic's free picture with its credit, or none", async () => {
    const { coursePicture } = await import("./courses");
    const credit = { author: "Jane Doe", license: "CC BY-SA 4.0", source: "https://commons.wikimedia.org/wiki/File:X.jpg" };
    const topics = new Map<string, unknown>([
      ["a", { body: { diagram: { format: "mermaid", content: "graph TD", alt: "x" } } }],
      ["b", { body: { diagram: { format: "image", content: "https://upload.wikimedia.org/x.jpg", alt: "A test", credit } } }],
    ]);
    const store = { getMany: async () => topics } as never;
    expect(await coursePicture(store, { pictureKeys: ["a", "b"] })).toEqual({ url: "https://upload.wikimedia.org/x.jpg", alt: "A test", credit });
    expect(await coursePicture(store, { pictureKeys: ["a"] })).toBeNull();
    expect(await coursePicture(store, { pictureKeys: [] })).toBeNull();
  });
});
