import { describe, expect, it, vi } from "vitest";
import { CourseSchema, PackSchema, catalogKey, type Course } from "@learning-os/schema";
import type { ConceptKey, PublishedConcept, SectionOutput } from "@learning-os/pack-builder";
import { loadProfiles } from "@/kernel/packBuilderData";
import { createCatalogStore, type CatalogIO } from "./store";
import { createCatalogProvider } from "./provider";
import { assembleFrom, packFromCatalog } from "./fromCatalog";

/** A shared in-memory Firestore for several "people" (each gets its own store, as on separate devices). */
function world() {
  const docs = new Map<string, Record<string, unknown>>();
  const io = (uid: string): CatalogIO => ({
    uid: () => uid,
    get: async (path) => docs.get(path) ?? null,
    async commitPublish({ key, entry, subjectKey, index, quota }) {
      if (docs.has(`catalog/${key}`)) throw new Error("permission-denied");
      docs.set(`catalog/${key}`, entry);
      const old = (docs.get(`catalogIndex/${subjectKey}`) ?? { entries: {} }) as { entries: Record<string, string> };
      docs.set(`catalogIndex/${subjectKey}`, { ...old, ...index, entries: { ...old.entries, ...(index.entries as Record<string, string>) } });
      docs.set(`catalogQuota/${uid}`, quota);
    },
    setReport: async () => undefined,
    now: () => ({ toMillis: () => Date.now() }),
  });
  return { docs, store: (uid: string) => createCatalogStore(io(uid)) };
}

const section = (n: number): SectionOutput => ({
  explanations: { simple: `simple ${n}`, standard: `standard ${n}`, deep: `deep ${n}` },
  questions: [{ type: "mcq", stem: `Which one ${n}?`, options: ["A", "B"], answer: "A", hintLadder: [] }],
  workedExamples: [],
  keyPoints: [],
});

const course: Pick<Course, "title" | "subject" | "level" | "language"> = { title: "Software Testing 101", subject: "Software testing", level: "beginner" };
const key = (title: string): ConceptKey => ({ subject: "Software Testing 101", title, summary: `About ${title}.`, level: "University", language: "en", profileId: "general" });
const published = (n: number, origin: PublishedConcept["origin"] = "brief"): PublishedConcept => ({ section: section(n), origin });

describe("the catalog as the builder's concept provider", () => {
  it("a concept one guest's build wrote is found by another guest's build of the same course (published under its title, at its level)", async () => {
    const w = world();
    const a = createCatalogProvider(w.store("gus"), async () => course);
    await a.publish(key("Equivalence partitioning"), published(1));
    expect(w.docs.has(`catalog/${catalogKey({ subject: "Software Testing 101", title: "Equivalence partitioning", level: "beginner", language: "en" })}`)).toBe(true);

    const b = createCatalogProvider(w.store("liam"), async () => course);
    expect((await b.lookup(key("Equivalence partitioning")))?.section).toEqual(section(1));
    expect((await b.lookup(key("Equivalence Partitioning techniques")))?.section).toEqual(section(1));
    expect(await b.lookup(key("Boundary value analysis"))).toBeUndefined();
  });

  it("a differently titled course finds it through its subject", async () => {
    const w = world();
    await createCatalogProvider(w.store("gus"), async () => ({ title: "Software testing", level: "beginner" })).publish({ ...key("Equivalence partitioning"), subject: "Software testing" }, published(1));
    const other = { title: "Software Testing (CS 342)", subject: "Software testing", level: "beginner" as const };
    const b = createCatalogProvider(w.store("liam"), async () => other);
    expect((await b.lookup({ ...key("Equivalence partitioning"), subject: other.title }))?.section).toEqual(section(1));
  });

  it("a publish that was capped or refused is reported to the builder, so it is offered again next build", async () => {
    const store = world().store("gus");
    vi.spyOn(store, "publish").mockResolvedValueOnce("capped").mockResolvedValueOnce("exists");
    const p = createCatalogProvider(store, async () => course);
    await expect(p.publish(key("A"), published(1))).rejects.toThrow(/capped/);
    await expect(p.publish(key("B"), published(1))).resolves.toBeUndefined();
  });

  it("never publishes a build from the learner's own files or library (privacy-stance)", async () => {
    const store = world().store("gus");
    const spy = vi.spyOn(store, "publish");
    const p = createCatalogProvider(store, async () => course);
    await p.publish(key("My lecture notes"), { section: section(1), origin: "learner" } as unknown as PublishedConcept);
    expect(spy).not.toHaveBeenCalled();
  });

  it("a stored topic that does not validate is a miss, never handed to the builder", async () => {
    const w = world();
    const k = catalogKey({ subject: "Software testing", title: "Bad", level: "beginner", language: "en" });
    w.docs.set("catalogIndex/software-testing", { subject: "Software testing", entries: { [k]: "Bad" }, lastKey: k, updatedAt: { toMillis: () => 1 } });
    w.docs.set(`catalog/${k}`, { schemaVersion: 1, subject: "Software testing", subjectKey: "software-testing", title: "Bad", titleKey: "bad", level: "beginner", language: "en", origin: "brief", model: "m", body: JSON.stringify({ title: "Bad", summary: "s", section: { explanations: { simple: "only" } } }), builtBy: "x", createdAt: { toMillis: () => 1 } });
    const p = createCatalogProvider(w.store("liam"), async () => course);
    expect(await p.lookup(key("Bad"))).toBeUndefined();
  });

  it("without the course, the builder's own subject is used and its level is read as a catalog level", async () => {
    const w = world();
    await createCatalogProvider(w.store("gus"), async () => undefined).publish({ ...key("Unit testing"), level: "Advanced" }, published(2));
    expect(w.docs.has(`catalog/${catalogKey({ subject: "Software Testing 101", title: "Unit testing", level: "advanced", language: "en" })}`)).toBe(true);
  });
});

describe("a unit copied from the catalog", () => {
  const profile = loadProfiles().find((p) => p.id === "general")!;
  const full = (topics: { title: string; catalogKey?: string; included?: boolean }[]): Course =>
    CourseSchema.parse({ id: "c-st", title: "Software Testing 101", subject: "Software testing", level: "beginner", units: [{ id: "u-bb", title: "Black-box testing", order: 0, topics: topics.map((t, i) => ({ id: `t${i + 1}`, ...t })) }], createdAt: 1, updatedAt: 1 });

  it("is a valid pack with one concept per picked topic, in the learner's order", async () => {
    const w = world();
    const a = createCatalogProvider(w.store("gus"), async () => course);
    await a.publish(key("Equivalence partitioning"), published(1));
    await a.publish(key("Boundary value analysis"), published(2));
    const c = full([{ title: "Boundary value analysis" }, { title: "Equivalence partitioning" }, { title: "Mutation testing", included: false }]);
    const pack = await packFromCatalog(w.store("liam"), c, c.units[0]!, { packId: "st--u-bb", profile });
    expect(PackSchema.safeParse(pack).success).toBe(true);
    expect(pack!.concepts.map((x) => x.title)).toEqual(["Boundary value analysis", "Equivalence partitioning"]);
    expect(pack!.questions.length).toBe(2);
    expect(pack!.id).toBe("st--u-bb");
  });

  it("is not made when any picked topic is missing", async () => {
    const w = world();
    await createCatalogProvider(w.store("gus"), async () => course).publish(key("Equivalence partitioning"), published(1));
    const c = full([{ title: "Equivalence partitioning" }, { title: "Boundary value analysis" }]);
    expect(await packFromCatalog(w.store("liam"), c, c.units[0]!, { packId: "p", profile })).toBeNull();
  });

  it("two topics with the same title get different concept ids", () => {
    const t = (title: string) => ({ key: title, title, model: "m", origin: "brief" as const, body: { title, summary: "s", section: section(1) } });
    const pack = assembleFrom([t("Intro"), t("Intro")], { title: "U", packId: "p", profile, subject: "S", level: "beginner", language: "en" });
    expect(new Set(pack!.concepts.map((c) => c.id)).size).toBe(2);
  });
});
