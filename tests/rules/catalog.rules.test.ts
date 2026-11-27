import { describe, expect, it } from "vitest";
import { collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, Timestamp, updateDoc, writeBatch, type Firestore } from "firebase/firestore";
import { CatalogEntryDocSchema, catalogKey, catalogQuotaDay, catalogSlug, CATALOG_LIMITS, type CatalogLevel } from "@learning-os/schema";
import { assertFails, assertSucceeds, dbFor, dbOf, environment, useRulesEnvironment } from "./harness";

/**
 * ADR-011: the shared topic catalog. Any signed-in person, guests included (decision D2), reads topics by key and publishes a
 * topic once, in one batch with its subject's index and their own daily count. Nobody edits or deletes a topic. Every rule
 * below has a test that fails without it. `gus` is a guest, `lena` a signed-in learner, `otto` another signed-in user.
 */
useRulesEnvironment("demo-learning-os-catalog");

const SUBJECT = "Software testing";
const SK = catalogSlug(SUBJECT, CATALOG_LIMITS.subjectKey);
const parts = (title: string, level: CatalogLevel = "beginner", language = "en") => ({ subject: SUBJECT, title, level, language });
const keyOf = (title: string, level: CatalogLevel = "beginner") => catalogKey(parts(title, level));
const today = () => catalogQuotaDay(new Date());

const body = (title: string) =>
  JSON.stringify({
    concept: { id: "c1", title, summary: "s", prerequisites: [], explanations: { simple: "a", standard: "b", deep: "c" }, sourceRefs: [] },
    questions: [],
  });

const entry = (uid: string, title: string, over: Record<string, unknown> = {}) => ({
  schemaVersion: 1,
  subject: SUBJECT,
  subjectKey: SK,
  title,
  titleKey: catalogSlug(title),
  level: "beginner",
  language: "en",
  origin: "outline",
  model: "gemini-test",
  body: body(title),
  builtBy: uid,
  createdAt: serverTimestamp(),
  ...over,
});

interface PublishOpts {
  uid: string;
  title: string;
  key?: string;
  entry?: Record<string, unknown>;
  /** false: no index write. An object: fields that replace the index write. */
  index?: false | Record<string, unknown>;
  quota?: false | Record<string, unknown>;
  subjectKey?: string;
}

/** The batch the client sends (apps/app/src/catalog/store.ts): topic, index entry (merge), daily count. */
function publish(db: Firestore, o: PublishOpts, count = 1) {
  const key = o.key ?? keyOf(o.title);
  const batch = writeBatch(db);
  batch.set(doc(db, `catalog/${key}`), entry(o.uid, o.title, o.entry));
  if (o.index !== false) {
    batch.set(doc(db, `catalogIndex/${o.subjectKey ?? SK}`), { subject: SUBJECT, entries: { [key]: o.title }, lastKey: key, updatedAt: serverTimestamp(), ...(o.index ?? {}) }, { merge: true });
  }
  if (o.quota !== false) {
    batch.set(doc(db, `catalogQuota/${o.uid}`), { day: today(), count, lastKey: key, updatedAt: serverTimestamp(), ...(o.quota ?? {}) });
  }
  return batch.commit();
}

const guest = () => dbFor("guest");
const lena = () => dbFor("learner");

/** Writes with the rules off (seeding). */
async function seedDocs(docs: Record<string, Record<string, unknown>>) {
  await environment().withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore() as unknown as Firestore;
    for (const [path, data] of Object.entries(docs)) await setDoc(doc(db, path), data);
  });
}

const now = () => Timestamp.now();
const seedTopic = (title: string, uid = "otto") => {
  const key = keyOf(title);
  return seedDocs({
    [`catalog/${key}`]: { ...entry(uid, title), createdAt: now() },
    [`catalogIndex/${SK}`]: { subject: SUBJECT, entries: { [key]: title }, lastKey: key, updatedAt: now() },
  });
};

describe("reading", () => {
  it("a guest and a signed-in user read a topic and the subject index by key; a visitor who is not signed in cannot", async () => {
    await seedTopic("Black box testing");
    for (const db of [guest(), lena()]) {
      await assertSucceeds(getDoc(doc(db, `catalog/${keyOf("Black box testing")}`)));
      await assertSucceeds(getDoc(doc(db, `catalogIndex/${SK}`)));
    }
    await assertFails(getDoc(doc(dbFor("anon"), `catalog/${keyOf("Black box testing")}`)));
    await assertFails(getDoc(doc(dbFor("anon"), `catalogIndex/${SK}`)));
  });

  it("nobody lists the catalog, the index or anyone's reports", async () => {
    await seedTopic("Black box testing");
    await assertFails(getDocs(collection(lena(), "catalog")));
    await assertFails(getDocs(collection(lena(), "catalogIndex")));
    await assertFails(getDocs(collection(lena(), "catalogQuota")));
    await assertFails(getDocs(collection(lena(), `catalog/${keyOf("Black box testing")}/reports`)));
  });

  it("a daily count is read by its owner only", async () => {
    await seedDocs({ "catalogQuota/lena": { day: today(), count: 1, lastKey: "x", updatedAt: now() } });
    await assertSucceeds(getDoc(doc(lena(), "catalogQuota/lena")));
    await assertFails(getDoc(doc(guest(), "catalogQuota/lena")));
  });
});

describe("publishing a topic", () => {
  it("a guest publishes (decision D2): topic, index entry and daily count in one batch", async () => {
    await assertSucceeds(publish(guest(), { uid: "gus", title: "Black box testing" }));
    const stored = (await getDoc(doc(guest(), `catalog/${keyOf("Black box testing")}`))).data();
    expect(CatalogEntryDocSchema.safeParse(stored).success).toBe(true);
  });

  it("a signed-in user publishes a second topic of the same subject: the index gains one entry and the count goes up by one", async () => {
    await assertSucceeds(publish(lena(), { uid: "lena", title: "Black box testing" }));
    await assertSucceeds(publish(lena(), { uid: "lena", title: "White box testing" }, 2));
    const index = (await getDoc(doc(lena(), `catalogIndex/${SK}`))).data();
    expect(Object.keys(index?.entries ?? {})).toHaveLength(2);
    expect((await getDoc(doc(lena(), "catalogQuota/lena"))).data()?.count).toBe(2);
  });

  it("a different level or language is a different topic", async () => {
    await assertSucceeds(publish(lena(), { uid: "lena", title: "Unit testing" }));
    await assertSucceeds(publish(lena(), { uid: "lena", title: "Unit testing", key: keyOf("Unit testing", "advanced"), entry: { level: "advanced" } }, 2));
  });

  it("a visitor who is not signed in cannot publish", async () => {
    await assertFails(publish(dbFor("anon"), { uid: "anon-visitor", title: "Black box testing" }));
  });

  it("refused without the index entry, or without the daily count", async () => {
    await assertFails(publish(lena(), { uid: "lena", title: "Black box testing", index: false }));
    await assertFails(publish(lena(), { uid: "lena", title: "Black box testing", quota: false }));
  });

  it("refused when the key does not match the topic's subject, title, level and language", async () => {
    const wrong = keyOf("Something else");
    await assertFails(publish(lena(), { uid: "lena", title: "Black box testing", key: wrong }));
    await assertFails(publish(lena(), { uid: "lena", title: "Black box testing", entry: { level: "advanced" } }));
    await assertFails(publish(lena(), { uid: "lena", title: "Black box testing", entry: { language: "hi" } }));
  });

  it("refused when it claims someone else built it", async () => {
    await assertFails(publish(lena(), { uid: "lena", title: "Black box testing", entry: { builtBy: "otto" } }));
  });

  it("refused with a client clock instead of server time", async () => {
    await assertFails(publish(lena(), { uid: "lena", title: "Black box testing", entry: { createdAt: Timestamp.fromMillis(Date.now() - 60_000) } }));
  });

  it("refused for a topic built from the learner's own material (privacy-stance)", async () => {
    for (const origin of ["library", "files", "source"]) {
      await assertFails(publish(lena(), { uid: "lena", title: "Black box testing", entry: { origin } }));
    }
    for (const origin of ["outline", "brief", "web"]) {
      await environment().clearFirestore();
      await assertSucceeds(publish(lena(), { uid: "lena", title: "Black box testing", entry: { origin } }));
    }
  });

  it("refused when the schema is wrong: unknown or missing fields, bad level, language, slugs, version or sizes", async () => {
    const t = "Black box testing";
    const bad: Record<string, unknown>[] = [
      { extra: true },
      { schemaVersion: 2 },
      { level: "expert" },
      { language: "EN" },
      { subject: "" },
      { subject: "x".repeat(81) },
      { title: "x".repeat(201) },
      { model: "" },
      { body: "" },
      { body: "x".repeat(CATALOG_LIMITS.body + 1) },
    ];
    for (const over of bad) await assertFails(publish(lena(), { uid: "lena", title: t, entry: over }));
    // A key built from a slug that is not normalised.
    await assertFails(publish(lena(), { uid: "lena", title: t, key: `${SK}~Black-Box~beginner~en`, entry: { titleKey: "Black-Box" } }));
    // A missing field.
    const db = lena();
    const key = keyOf(t);
    const batch = writeBatch(db);
    const { model: _model, ...noModel } = entry("lena", t);
    batch.set(doc(db, `catalog/${key}`), noModel);
    batch.set(doc(db, `catalogIndex/${SK}`), { subject: SUBJECT, entries: { [key]: t }, lastKey: key, updatedAt: serverTimestamp() }, { merge: true });
    batch.set(doc(db, "catalogQuota/lena"), { day: today(), count: 1, lastKey: key, updatedAt: serverTimestamp() });
    await assertFails(batch.commit());
  });

  it("the largest allowed body is accepted", async () => {
    await assertSucceeds(publish(lena(), { uid: "lena", title: "Black box testing", entry: { body: "x".repeat(CATALOG_LIMITS.body) } }));
  });

  it("refused when two topics ride on one index entry and one count", async () => {
    const db = lena();
    const a = keyOf("Topic A");
    const b = keyOf("Topic B");
    const batch = writeBatch(db);
    batch.set(doc(db, `catalog/${a}`), entry("lena", "Topic A"));
    batch.set(doc(db, `catalog/${b}`), entry("lena", "Topic B"));
    batch.set(doc(db, `catalogIndex/${SK}`), { subject: SUBJECT, entries: { [a]: "Topic A" }, lastKey: a, updatedAt: serverTimestamp() }, { merge: true });
    batch.set(doc(db, "catalogQuota/lena"), { day: today(), count: 1, lastKey: a, updatedAt: serverTimestamp() });
    await assertFails(batch.commit());
  });
});

describe("a published topic never changes", () => {
  it("nobody updates or deletes it, including the person who built it", async () => {
    await seedTopic("Black box testing", "lena");
    const ref = doc(lena(), `catalog/${keyOf("Black box testing")}`);
    await assertFails(updateDoc(ref, { body: body("changed") }));
    await assertFails(deleteDoc(ref));
    await assertFails(deleteDoc(doc(dbFor("owner"), `catalog/${keyOf("Black box testing")}`)));
  });

  it("publishing the same key again is refused (someone else built it first)", async () => {
    await seedTopic("Black box testing", "otto");
    await assertFails(publish(lena(), { uid: "lena", title: "Black box testing" }));
  });
});

describe("the subject index", () => {
  it("cannot be written without a new topic in the same batch", async () => {
    await seedTopic("Black box testing");
    const key = keyOf("Black box testing");
    await assertFails(setDoc(doc(lena(), `catalogIndex/${SK}`), { entries: { [keyOf("Ghost")]: "Ghost" }, lastKey: keyOf("Ghost"), updatedAt: serverTimestamp() }, { merge: true }));
    await assertFails(setDoc(doc(lena(), `catalogIndex/${catalogSlug("Other subject")}`), { subject: "Other subject", entries: { [key]: "Black box testing" }, lastKey: key, updatedAt: serverTimestamp() }));
  });

  it("refused when the entry's title is not the topic's title", async () => {
    await assertFails(publish(lena(), { uid: "lena", title: "Black box testing", index: { entries: { [keyOf("Black box testing")]: "Something nicer" } } }));
  });

  it("refused when the topic belongs to another subject's index", async () => {
    await assertFails(publish(lena(), { uid: "lena", title: "Black box testing", subjectKey: "other-subject" }));
  });

  it("refused when a write removes, renames or adds more than one entry, or changes the subject", async () => {
    await seedTopic("Black box testing");
    const old = keyOf("Black box testing");
    const key = keyOf("White box testing");
    const db = lena();
    const attempt = (index: Record<string, unknown>, merge = true) => {
      const batch = writeBatch(db);
      batch.set(doc(db, `catalog/${key}`), entry("lena", "White box testing"));
      batch.set(doc(db, `catalogIndex/${SK}`), { lastKey: key, updatedAt: serverTimestamp(), ...index }, { merge });
      batch.set(doc(db, "catalogQuota/lena"), { day: today(), count: 1, lastKey: key, updatedAt: serverTimestamp() });
      return batch.commit();
    };
    // Replaces the whole map: the old entry is removed.
    await assertFails(attempt({ subject: SUBJECT, entries: { [key]: "White box testing" } }, false));
    await assertFails(attempt({ entries: { [key]: "White box testing", [old]: "Renamed" } }));
    await assertFails(attempt({ entries: { [key]: "White box testing", [keyOf("Ghost")]: "Ghost" } }));
    await assertFails(attempt({ subject: "Renamed subject", entries: { [key]: "White box testing" } }));
    await assertFails(attempt({ entries: { [key]: "White box testing" }, updatedAt: Timestamp.fromMillis(1) }));
    await assertSucceeds(attempt({ entries: { [key]: "White box testing" } }));
  });

  it("is never deleted", async () => {
    await seedTopic("Black box testing");
    await assertFails(deleteDoc(doc(lena(), `catalogIndex/${SK}`)));
  });
});

describe("the daily cap", () => {
  it("the count must go up by exactly one", async () => {
    await assertSucceeds(publish(lena(), { uid: "lena", title: "Topic 1" }));
    await assertFails(publish(lena(), { uid: "lena", title: "Topic 2" }, 3));
    await assertFails(publish(lena(), { uid: "lena", title: "Topic 2" }, 1));
    await assertSucceeds(publish(lena(), { uid: "lena", title: "Topic 2" }, 2));
  });

  it("a first publish starts at one", async () => {
    await assertFails(publish(lena(), { uid: "lena", title: "Topic 1" }, 0));
    await assertFails(publish(lena(), { uid: "lena", title: "Topic 1" }, 5));
  });

  it("starts again at one on a new day, and only on a new day", async () => {
    await seedDocs({ "catalogQuota/lena": { day: 20200101, count: CATALOG_LIMITS.perDay, lastKey: "x", updatedAt: now() } });
    await assertFails(publish(lena(), { uid: "lena", title: "Topic 1" }, CATALOG_LIMITS.perDay + 1));
    await assertSucceeds(publish(lena(), { uid: "lena", title: "Topic 1" }, 1));
  });

  it("the day must be today (UTC)", async () => {
    await assertFails(publish(lena(), { uid: "lena", title: "Topic 1", quota: { day: 20200101 } }));
  });

  it("refuses the publish after the cap is reached", async () => {
    await seedDocs({ "catalogQuota/lena": { day: today(), count: CATALOG_LIMITS.perDay, lastKey: "x", updatedAt: now() } });
    await assertFails(publish(lena(), { uid: "lena", title: "Topic 1" }, CATALOG_LIMITS.perDay + 1));
    await assertFails(publish(lena(), { uid: "lena", title: "Topic 1" }, 1));
  });

  it("cannot be reset by deleting it, or written without a new topic, or for someone else", async () => {
    await seedDocs({ "catalogQuota/lena": { day: today(), count: 5, lastKey: "x", updatedAt: now() } });
    await assertFails(deleteDoc(doc(lena(), "catalogQuota/lena")));
    await assertFails(setDoc(doc(lena(), "catalogQuota/lena"), { day: today(), count: 6, lastKey: keyOf("Ghost"), updatedAt: serverTimestamp() }));
    // Lena counts her topic against Otto.
    const db = lena();
    const key = keyOf("Topic 1");
    const batch = writeBatch(db);
    batch.set(doc(db, `catalog/${key}`), entry("lena", "Topic 1"));
    batch.set(doc(db, `catalogIndex/${SK}`), { subject: SUBJECT, entries: { [key]: "Topic 1" }, lastKey: key, updatedAt: serverTimestamp() }, { merge: true });
    batch.set(doc(db, "catalogQuota/otto"), { day: today(), count: 1, lastKey: key, updatedAt: serverTimestamp() });
    await assertFails(batch.commit());
  });

  it("refuses unknown fields and a client clock", async () => {
    await assertFails(publish(lena(), { uid: "lena", title: "Topic 1", quota: { extra: 1 } }));
    await assertFails(publish(lena(), { uid: "lena", title: "Topic 1", quota: { updatedAt: Timestamp.fromMillis(Date.now() - 60_000) } }));
  });
});

describe("reports", () => {
  const key = () => keyOf("Black box testing");
  const report = (db: Firestore, uid: string, over: Record<string, unknown> = {}) => setDoc(doc(db, `catalog/${key()}/reports/${uid}`), { reason: "wrong", note: "The answer to question 2 is wrong.", createdAt: serverTimestamp(), ...over });

  it("a guest and a signed-in user report a topic once, and read their own report back", async () => {
    await seedTopic("Black box testing");
    await assertSucceeds(report(guest(), "gus"));
    await assertSucceeds(setDoc(doc(lena(), `catalog/${key()}/reports/lena`), { reason: "spam", createdAt: serverTimestamp() }));
    await assertSucceeds(getDoc(doc(guest(), `catalog/${key()}/reports/gus`)));
    await assertFails(getDoc(doc(guest(), `catalog/${key()}/reports/lena`)));
  });

  it("refused in someone else's name, for a topic that does not exist, or with a bad reason, note or clock", async () => {
    await seedTopic("Black box testing");
    await assertFails(report(lena(), "otto"));
    await assertFails(setDoc(doc(lena(), `catalog/${keyOf("Ghost")}/reports/lena`), { reason: "wrong", createdAt: serverTimestamp() }));
    await assertFails(report(lena(), "lena", { reason: "boring" }));
    await assertFails(report(lena(), "lena", { note: "x".repeat(501) }));
    await assertFails(report(lena(), "lena", { extra: 1 }));
    await assertFails(report(lena(), "lena", { createdAt: Timestamp.fromMillis(Date.now() - 60_000) }));
    await assertFails(report(dbFor("anon"), "anon-visitor"));
  });

  it("a report is never changed or withdrawn", async () => {
    await seedTopic("Black box testing");
    await assertSucceeds(report(lena(), "lena"));
    await assertFails(updateDoc(doc(lena(), `catalog/${key()}/reports/lena`), { reason: "spam" }));
    await assertFails(deleteDoc(doc(lena(), `catalog/${key()}/reports/lena`)));
  });
});

describe("abuse", () => {
  it("a guest cannot fill storage: the 201st topic of the day is refused", async () => {
    await seedDocs({ "catalogQuota/gus": { day: today(), count: CATALOG_LIMITS.perDay - 1, lastKey: "x", updatedAt: now() } });
    await assertSucceeds(publish(guest(), { uid: "gus", title: "Last one" }, CATALOG_LIMITS.perDay));
    await assertFails(publish(guest(), { uid: "gus", title: "One too many" }, CATALOG_LIMITS.perDay + 1));
  });

  it("a key that names another path is refused", async () => {
    await seedTopic("Black box testing");
    const db = dbOf("lena");
    await assertFails(setDoc(doc(db, "catalogQuota/lena"), { day: today(), count: 1, lastKey: `${keyOf("Black box testing")}/reports/lena`, updatedAt: serverTimestamp() }));
  });
});

/** Each test below isolates one rule that another rule would otherwise also catch (found by a mutation check). */
describe("each rule on its own", () => {
  const db = () => lena();
  /** A batch with every part right except what `over` changes; `extra` adds writes. */
  const batchFor = (o: { title: string; key?: string; entry?: Record<string, unknown>; index?: Record<string, unknown> }, extra?: (b: ReturnType<typeof writeBatch>, key: string) => void) => {
    const d = db();
    const key = o.key ?? keyOf(o.title);
    const b = writeBatch(d);
    b.set(doc(d, `catalog/${key}`), entry("lena", o.title, o.entry));
    b.set(doc(d, `catalogIndex/${SK}`), { subject: SUBJECT, entries: { [key]: o.title }, lastKey: key, updatedAt: serverTimestamp(), ...(o.index ?? {}) }, { merge: true });
    b.set(doc(d, "catalogQuota/lena"), { day: today(), count: 1, lastKey: key, updatedAt: serverTimestamp() });
    extra?.(b, key);
    return b.commit();
  };

  it("a title key that is lower case but not a normalised slug", async () => {
    await assertFails(batchFor({ title: "Black box", key: `${SK}~black--box~beginner~en`, entry: { titleKey: "black--box" } }));
  });

  it("a title over 200 characters, with a matching index entry", async () => {
    const t = "x".repeat(201);
    await assertFails(batchFor({ title: t }));
    await assertSucceeds(batchFor({ title: "x".repeat(200) }));
  });

  it("a level or language outside the list, with a key that matches it", async () => {
    const tk = catalogSlug("Black box");
    await assertFails(batchFor({ title: "Black box", key: `${SK}~${tk}~expert~en`, entry: { level: "expert" } }));
    await assertFails(batchFor({ title: "Black box", key: `${SK}~${tk}~beginner~engl`, entry: { language: "engl" } }));
  });

  it("an index entry for a topic that already existed (only new topics are indexed)", async () => {
    const key = keyOf("Old topic");
    await seedDocs({ [`catalog/${key}`]: { ...entry("otto", "Old topic"), createdAt: now() } });
    await assertFails(setDoc(doc(db(), `catalogIndex/${SK}`), { subject: SUBJECT, entries: { [key]: "Old topic" }, lastKey: key, updatedAt: serverTimestamp() }));
  });

  it("the same new topic also added to another subject's index", async () => {
    await assertFails(
      batchFor({ title: "Black box" }, (b, key) => b.set(doc(db(), "catalogIndex/other-subject"), { subject: "Other", entries: { [key]: "Black box" }, lastKey: key, updatedAt: serverTimestamp() })),
    );
  });

  it("an index with an unknown field", async () => {
    await assertFails(batchFor({ title: "Black box", index: { extra: 1 } }));
  });

  it("counting the topic against someone else as well", async () => {
    await assertFails(batchFor({ title: "Black box" }, (b, key) => b.set(doc(db(), "catalogQuota/otto"), { day: today(), count: 1, lastKey: key, updatedAt: serverTimestamp() })));
  });

  it("a count raised with a report's path as the key", async () => {
    const key = keyOf("Black box testing");
    await seedTopic("Black box testing");
    const d = db();
    const b = writeBatch(d);
    b.set(doc(d, `catalog/${key}/reports/lena`), { reason: "wrong", createdAt: serverTimestamp() });
    b.set(doc(d, "catalogQuota/lena"), { day: today(), count: 1, lastKey: `${key}/reports/lena`, updatedAt: serverTimestamp() });
    await assertFails(b.commit());
  });
});
