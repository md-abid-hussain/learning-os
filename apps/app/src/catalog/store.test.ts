import { describe, expect, it } from "vitest";
import { CATALOG_LIMITS, catalogKey, catalogQuotaDay } from "@learning-os/schema";
import type { CatalogBody } from "./body";
import { createCatalogStore, parseCatalogTopic, type CatalogIO } from "./store";

const block = (_id = "c1", title = "Black box testing"): CatalogBody => ({
  title,
  summary: "Testing a program from the outside.",
  section: { explanations: { simple: "a", standard: "b", deep: "c" }, questions: [{ type: "numeric", stem: "?", answer: "1", hintLadder: [] }], workedExamples: [], keyPoints: [] },
});

const NOW = { toMillis: () => Date.now() };

/** An in-memory Firestore that keeps the rules' main promises: a topic is created once, and the count goes up by one. */
function fakeIO(uid: string | null = "gus", docs = new Map<string, Record<string, unknown>>()) {
  const writes: string[] = [];
  let failNext = false;
  const io: CatalogIO = {
    uid: () => uid,
    async get(path) {
      return docs.get(path) ?? null;
    },
    async commitPublish({ key, entry, subjectKey, index, quota }) {
      if (failNext) {
        failNext = false;
        throw new Error("permission-denied");
      }
      if (docs.has(`catalog/${key}`)) throw new Error("permission-denied");
      const before = docs.get(`catalogQuota/${uid}`) as { day: number; count: number } | undefined;
      const q = quota as { day: number; count: number };
      if (q.count !== (before && before.day === q.day ? before.count + 1 : 1)) throw new Error("permission-denied");
      docs.set(`catalog/${key}`, entry);
      const old = (docs.get(`catalogIndex/${subjectKey}`) ?? { entries: {} }) as { subject?: string; entries: Record<string, string> };
      // The rules refuse a merge that changes an existing index's subject label.
      if (old.subject !== undefined && old.subject !== index.subject) throw new Error("permission-denied");
      docs.set(`catalogIndex/${subjectKey}`, { ...old, ...index, entries: { ...old.entries, ...(index.entries as Record<string, string>) } });
      docs.set(`catalogQuota/${uid}`, quota);
      writes.push(key);
    },
    async setReport(path, data) {
      docs.set(path, data);
    },
    now: () => NOW,
  };
  return { io, docs, writes, failOnce: () => (failNext = true) };
}

const ref = (title: string) => ({ subject: "Software testing", title, level: "beginner" as const, language: "en" });

describe("publish and look up", () => {
  it("a published topic is ready and looks up as the same block, for another person too", async () => {
    const a = fakeIO("gus");
    const store = createCatalogStore(a.io);
    expect(await store.publish({ ...ref("Black box testing"), body: block(), origin: "outline", model: "m" })).toBe("published");
    expect(await store.ready([ref("black-box testing"), ref("White box testing")])).toEqual(new Set([catalogKey(ref("Black box testing"))]));

    const other = createCatalogStore(fakeIO("liam", a.docs).io);
    const found = await other.lookup([ref("Black Box Testing")]);
    expect(found.get(catalogKey(ref("Black box testing")))?.body).toEqual(block());
  });

  it("never publishes a topic built from the learner's own files or library (privacy-stance)", async () => {
    const a = fakeIO();
    const store = createCatalogStore(a.io);
    expect(await store.publish({ ...ref("Mine"), body: block(), origin: "files", model: "m" })).toBe("skipped");
    expect(await store.publish({ ...ref("Mine"), body: block(), origin: "library", model: "m" })).toBe("skipped");
    expect(a.writes).toEqual([]);
  });

  it("publishes only the topic's own fields, and refuses a body a reader would refuse", async () => {
    const a = fakeIO();
    const store = createCatalogStore(a.io);
    const b = { ...block(), sourceId: "lecture-notes", extra: "private" } as CatalogBody;
    expect(await store.publish({ ...ref("T"), body: b, origin: "brief", model: "m" })).toBe("published");
    const stored = JSON.parse(String(a.docs.get(`catalog/${catalogKey(ref("T"))}`)?.body));
    expect(Object.keys(stored).sort()).toEqual(["section", "summary", "title"]);
    expect(await store.publish({ ...ref("U"), body: { ...block(), section: { explanations: { simple: "" } } } as unknown as CatalogBody, origin: "brief", model: "m" })).toBe("skipped");
  });

  it("a second person whose subject is written differently adds to the same index, under its first label", async () => {
    const a = fakeIO("gus");
    await createCatalogStore(a.io).publish({ ...ref("Black box testing"), body: block(), origin: "outline", model: "m" });
    const b = createCatalogStore(fakeIO("liam", a.docs).io);
    expect(await b.publish({ ...ref("White box testing"), subject: "Software Testing", body: block(), origin: "outline", model: "m" })).toBe("published");
    expect(a.docs.get("catalogIndex/software-testing")).toMatchObject({ subject: "Software testing" });
    expect(Object.keys((a.docs.get("catalogIndex/software-testing") as { entries: object }).entries)).toHaveLength(2);
  });

  it("someone else got there first: the result is 'exists', and it is ready", async () => {
    const a = fakeIO("gus");
    await createCatalogStore(a.io).publish({ ...ref("T"), body: block(), origin: "web", model: "m" });
    const b = createCatalogStore(fakeIO("liam", a.docs).io);
    expect(await b.publish({ ...ref("T"), body: block(), origin: "web", model: "m" })).toBe("exists");
    expect((await b.ready([ref("T")])).size).toBe(1);
  });

  it("counts publishes one at a time, even when started together, and stops at the daily cap", async () => {
    const a = fakeIO("gus");
    const store = createCatalogStore(a.io);
    const results = await Promise.all(Array.from({ length: 5 }, (_, i) => store.publish({ ...ref(`Topic ${i}`), body: block(), origin: "outline", model: "m" })));
    expect(results).toEqual(Array(5).fill("published"));
    expect(a.docs.get("catalogQuota/gus")?.count).toBe(5);

    a.docs.set("catalogQuota/gus", { day: catalogQuotaDay(new Date()), count: CATALOG_LIMITS.perDay, lastKey: "x", updatedAt: NOW });
    expect(await store.publish({ ...ref("One more"), body: block(), origin: "outline", model: "m" })).toBe("capped");
  });

  it("a refused write that is not a duplicate reports 'refused', and the next publish still runs", async () => {
    const a = fakeIO();
    const store = createCatalogStore(a.io);
    a.failOnce();
    expect(await store.publish({ ...ref("A"), body: block(), origin: "outline", model: "m" })).toBe("refused");
    expect(await store.publish({ ...ref("B"), body: block(), origin: "outline", model: "m" })).toBe("published");
  });

  it("not signed in: nothing is published or reported", async () => {
    const store = createCatalogStore(fakeIO(null).io);
    expect(await store.publish({ ...ref("A"), body: block(), origin: "outline", model: "m" })).toBe("skipped");
    expect(await store.report("k", "wrong")).toBe(false);
  });

  it("a report is written under the reporter's uid", async () => {
    const a = fakeIO("gus");
    expect(await createCatalogStore(a.io).report("k", "wrong", "  Q2 is wrong ")).toBe(true);
    expect(a.docs.get("catalog/k/reports/gus")).toMatchObject({ reason: "wrong", note: "Q2 is wrong" });
  });
});

describe("untrusted entries", () => {
  const key = catalogKey(ref("Black box testing"));
  const doc = (over: Record<string, unknown> = {}) => ({
    schemaVersion: 1,
    subject: "Software testing",
    subjectKey: "software-testing",
    title: "Black box testing",
    titleKey: "black-box-testing",
    level: "beginner",
    language: "en",
    origin: "outline",
    model: "m",
    body: JSON.stringify(block()),
    builtBy: "otto",
    createdAt: NOW,
    ...over,
  });

  it("is used only when the document, its key and its body all validate", () => {
    expect(parseCatalogTopic(key, doc())).not.toBeNull();
    expect(parseCatalogTopic(key, doc({ body: "not json" }))).toBeNull();
    expect(parseCatalogTopic(key, doc({ body: JSON.stringify({ title: "x", summary: "y", section: { explanations: {} } }) }))).toBeNull();
    expect(parseCatalogTopic(key, doc({ body: JSON.stringify({ ...block(), diagram: { format: "svg", content: "<svg><script>alert(1)</script></svg>", alt: "x" } }) }))?.body.diagram?.content ?? "").not.toContain("script");
    expect(parseCatalogTopic(key, doc({ level: "advanced" }))).toBeNull();
    expect(parseCatalogTopic(key, doc({ extra: 1 }))).toBeNull();
    expect(parseCatalogTopic(key, null)).toBeNull();
  });

  it("lookup leaves out a bad entry and an index that does not validate", async () => {
    const docs = new Map<string, Record<string, unknown>>([
      ["catalogIndex/software-testing", { subject: "Software testing", entries: { [key]: "Black box testing" }, lastKey: key, updatedAt: NOW }],
      [`catalog/${key}`, doc({ body: "{}" })],
    ]);
    const store = createCatalogStore(fakeIO("gus", docs).io);
    expect((await store.ready([ref("Black box testing")])).size).toBe(1);
    expect((await store.lookup([ref("Black box testing")])).size).toBe(0);

    docs.set("catalogIndex/other", { entries: "nope" });
    expect((await createCatalogStore(fakeIO("gus", docs).io).index("Other")).size).toBe(0);
  });

  it("an unreachable catalog means nothing is ready, and is asked again next time", async () => {
    let calls = 0;
    const io = { ...fakeIO().io, get: async () => (calls++ === 0 ? Promise.reject(new Error("offline")) : null) };
    const store = createCatalogStore(io);
    expect((await store.index("S")).size).toBe(0);
    await store.index("S");
    expect(calls).toBe(2);
  });

  it("a read that never answers counts as nothing ready, and is asked again", async () => {
    let calls = 0;
    const io = { ...fakeIO().io, get: () => (calls++ === 0 ? new Promise<null>(() => undefined) : Promise.resolve(null)) };
    const store = createCatalogStore(io, { readTimeoutMs: 20 });
    expect((await store.index("S")).size).toBe(0);
    await store.index("S");
    expect(calls).toBe(2);
  });
});
