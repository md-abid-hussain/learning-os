import { describe, it } from "vitest";
import { collection, deleteDoc, doc, getDoc, getDocs, limit, query, serverTimestamp, setDoc, Timestamp, updateDoc, where, writeBatch, type Firestore } from "firebase/firestore";
import { CATALOG_COURSE_LIMITS, catalogCourseKey, catalogCourseWords, catalogQuotaDay, catalogSlug, CATALOG_LIMITS } from "@learning-os/schema";
import { assertFails, assertSucceeds, dbFor, environment, useRulesEnvironment } from "./harness";

/**
 * ADR-011: catalog courses. Any signed-in person, guests included, reads and searches course outlines (by subject or one
 * word, at most 50 a query) and publishes one once, with one more on their daily course count (20). Nobody edits or deletes
 * one. Each rule has a test that fails without it. `gus` is a guest, `lena` a signed-in learner.
 */
useRulesEnvironment("demo-learning-os-catalog-courses");

const TITLE = "Software testing";
const SK = catalogSlug(TITLE, CATALOG_LIMITS.subjectKey);
const KEY = catalogCourseKey({ title: TITLE, level: "beginner", language: "en" });
const today = () => catalogQuotaDay(new Date());
const past = () => Timestamp.fromMillis(Date.now() - 60_000);

const course = (uid: string, over: Record<string, unknown> = {}) => ({
  schemaVersion: 1,
  title: TITLE,
  subjectKey: SK,
  level: "beginner",
  language: "en",
  kind: "Self-paced",
  origin: "web",
  unitCount: 2,
  topicCount: 4,
  words: catalogCourseWords(TITLE),
  body: JSON.stringify({ units: [{ title: "Black-box", topics: ["A", "B"] }, { title: "White-box", topics: ["C", "D"] }] }),
  builtBy: uid,
  createdAt: serverTimestamp(),
  ...over,
});

function publish(db: Firestore, uid: string, o: { key?: string; course?: Record<string, unknown>; quota?: false | Record<string, unknown>; count?: number } = {}) {
  const key = o.key ?? KEY;
  const b = writeBatch(db);
  b.set(doc(db, `catalogCourses/${key}`), course(uid, o.course));
  if (o.quota !== false) b.set(doc(db, `catalogCourseQuota/${uid}`), { day: today(), count: o.count ?? 1, lastKey: key, updatedAt: serverTimestamp(), ...(o.quota ?? {}) });
  return b.commit();
}

const lena = () => dbFor("learner");
const guest = () => dbFor("guest");

async function seed(docs: Record<string, Record<string, unknown>>) {
  await environment().withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore() as unknown as Firestore;
    for (const [path, data] of Object.entries(docs)) await setDoc(doc(db, path), data);
  });
}
const seedCourse = () => seed({ [`catalogCourses/${KEY}`]: { ...course("otto"), createdAt: Timestamp.now() } });

describe("reading and searching", () => {
  it("a guest and a signed-in user read one by key and search by subject or a word, up to 50", async () => {
    await seedCourse();
    for (const db of [guest(), lena()]) {
      await assertSucceeds(getDoc(doc(db, `catalogCourses/${KEY}`)));
      await assertSucceeds(getDocs(query(collection(db, "catalogCourses"), where("subjectKey", "==", SK), limit(20))));
      await assertSucceeds(getDocs(query(collection(db, "catalogCourses"), where("words", "array-contains", "testing"), limit(50))));
    }
  });

  it("a query without a limit, or over 50, is refused; a visitor who is not signed in reads nothing", async () => {
    await seedCourse();
    await assertFails(getDocs(collection(lena(), "catalogCourses")));
    await assertFails(getDocs(query(collection(lena(), "catalogCourses"), limit(51))));
    await assertFails(getDoc(doc(dbFor("anon"), `catalogCourses/${KEY}`)));
    await assertFails(getDocs(query(collection(dbFor("anon"), "catalogCourses"), limit(10))));
  });

  it("a course count is read by its owner only, and never listed", async () => {
    await seed({ "catalogCourseQuota/lena": { day: today(), count: 1, lastKey: "x", updatedAt: Timestamp.now() } });
    await assertSucceeds(getDoc(doc(lena(), "catalogCourseQuota/lena")));
    await assertFails(getDoc(doc(guest(), "catalogCourseQuota/lena")));
    await assertFails(getDocs(query(collection(lena(), "catalogCourseQuota"), limit(5))));
  });
});

describe("publishing a course", () => {
  it("a guest publishes once, with the daily count; the same key again is refused", async () => {
    await assertSucceeds(publish(guest(), "gus"));
    await assertFails(publish(lena(), "lena"));
  });

  it("refused without the count, for someone else, with a client clock, or with a key that does not match", async () => {
    await assertFails(publish(lena(), "lena", { quota: false }));
    await assertFails(publish(lena(), "lena", { course: { builtBy: "otto" } }));
    await assertFails(publish(lena(), "lena", { course: { createdAt: past() } }));
    await assertFails(publish(lena(), "lena", { key: `${SK}~advanced~en` }));
    await assertFails(publish(dbFor("anon"), "anon-visitor"));
  });

  it("refused when the schema is wrong", async () => {
    const bad: Record<string, unknown>[] = [
      { extra: 1 },
      { schemaVersion: 2 },
      { title: "" },
      { title: "x".repeat(121) },
      { kind: "" },
      { kind: "x".repeat(41) },
      { origin: "library" },
      { unitCount: 0 },
      { unitCount: 61 },
      { topicCount: 2401 },
      { words: Array.from({ length: 25 }, (_, i) => `w${i}`) },
      { words: "testing" },
      { words: ["software", { a: "b" }] },
      { words: ["Software"] },
      { words: ["x".repeat(1001)] },
      { body: "" },
      { body: "x".repeat(CATALOG_COURSE_LIMITS.body + 1) },
    ];
    for (const over of bad) await assertFails(publish(lena(), "lena", { course: over }));
    // Each with a key that matches it, so only the field's own check refuses it.
    await assertFails(publish(lena(), "lena", { key: "software--testing~beginner~en", course: { subjectKey: "software--testing" } }));
    await assertFails(publish(lena(), "lena", { key: `${SK}~expert~en`, course: { level: "expert" } }));
    await assertFails(publish(lena(), "lena", { key: `${SK}~beginner~engl`, course: { language: "engl" } }));
    // A missing field.
    const d = lena();
    const b = writeBatch(d);
    const { words: _w, ...noWords } = course("lena");
    b.set(doc(d, `catalogCourses/${KEY}`), noWords);
    b.set(doc(d, "catalogCourseQuota/lena"), { day: today(), count: 1, lastKey: KEY, updatedAt: serverTimestamp() });
    await assertFails(b.commit());
  });

  it("the largest allowed course is accepted, without a kind", async () => {
    const { kind: _k, ...noKind } = course("lena", { body: "x".repeat(CATALOG_COURSE_LIMITS.body), unitCount: 60, topicCount: 2400 });
    const d = lena();
    const b = writeBatch(d);
    b.set(doc(d, `catalogCourses/${KEY}`), noKind);
    b.set(doc(d, "catalogCourseQuota/lena"), { day: today(), count: 1, lastKey: KEY, updatedAt: serverTimestamp() });
    await assertSucceeds(b.commit());
  });

  it("nobody updates or deletes a course", async () => {
    await seedCourse();
    await assertFails(updateDoc(doc(lena(), `catalogCourses/${KEY}`), { title: "Changed" }));
    await assertFails(deleteDoc(doc(lena(), `catalogCourses/${KEY}`)));
  });
});

describe("the daily course count", () => {
  const other = (n: number) => catalogCourseKey({ title: `Course ${n}`, level: "beginner", language: "en" });
  const pub = (n: number, count: number, quota: Record<string, unknown> = {}) =>
    publish(lena(), "lena", { key: other(n), course: { title: `Course ${n}`, subjectKey: catalogSlug(`Course ${n}`, 60), words: catalogCourseWords(`Course ${n}`) }, count, quota });

  it("starts at one and goes up by exactly one", async () => {
    await assertFails(pub(1, 2));
    await assertSucceeds(pub(1, 1));
    await assertFails(pub(2, 3));
    await assertFails(pub(2, 1));
    await assertSucceeds(pub(2, 2));
  });

  it("starts again at one on a new day; the day must be today", async () => {
    await seed({ "catalogCourseQuota/lena": { day: 20200101, count: CATALOG_COURSE_LIMITS.perDay, lastKey: "x", updatedAt: Timestamp.now() } });
    await assertFails(pub(1, 1, { day: 20200101 }));
    await assertSucceeds(pub(1, 1));
  });

  it("stops at the cap", async () => {
    await seed({ "catalogCourseQuota/lena": { day: today(), count: CATALOG_COURSE_LIMITS.perDay, lastKey: "x", updatedAt: Timestamp.now() } });
    await assertFails(pub(1, CATALOG_COURSE_LIMITS.perDay + 1));
  });

  it("cannot be deleted, written without a new course, for someone else, with unknown fields or a client clock", async () => {
    await seed({ "catalogCourseQuota/lena": { day: today(), count: 3, lastKey: "x", updatedAt: Timestamp.now() } });
    await assertFails(deleteDoc(doc(lena(), "catalogCourseQuota/lena")));
    await assertFails(setDoc(doc(lena(), "catalogCourseQuota/lena"), { day: today(), count: 4, lastKey: other(9), updatedAt: serverTimestamp() }));
    await assertFails(pub(1, 4, { extra: 1 }));
    await assertFails(pub(1, 4, { updatedAt: past() }));
    // Lena also counts her course against Otto.
    const d = lena();
    const b = writeBatch(d);
    b.set(doc(d, `catalogCourses/${KEY}`), course("lena"));
    b.set(doc(d, "catalogCourseQuota/lena"), { day: today(), count: 4, lastKey: KEY, updatedAt: serverTimestamp() });
    b.set(doc(d, "catalogCourseQuota/otto"), { day: today(), count: 1, lastKey: KEY, updatedAt: serverTimestamp() });
    await assertFails(b.commit());
  });

  it("refuses two courses on one count", async () => {
    const d = lena();
    const b = writeBatch(d);
    b.set(doc(d, `catalogCourses/${KEY}`), course("lena"));
    b.set(doc(d, `catalogCourses/${other(2)}`), course("lena", { title: "Course 2", subjectKey: catalogSlug("Course 2", 60) }));
    b.set(doc(d, "catalogCourseQuota/lena"), { day: today(), count: 1, lastKey: KEY, updatedAt: serverTimestamp() });
    await assertFails(b.commit());
  });
});
