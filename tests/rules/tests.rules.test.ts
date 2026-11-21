import { describe, expect, it } from "vitest";
import { Timestamp, collection, doc, getDocs, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";
import { confirmMark, createTest, deleteTest, getMySubmission, getTest, listMyTests, listSubmissions, listTests, sendSubmission, type NewTest, type SubmissionInput } from "../../apps/web/src/exam/tests";
import { W, assertFails, assertSucceeds, dbFor, dbOf, useRulesEnvironment } from "./harness";

/**
 * Tests and submissions (screen specs S4.5 to S4.7) through the app's own functions against the Firestore emulator and the
 * real rules. In workspace W: `tessa` is a Teacher in batch b1, `lena` a Learner in b1, `liam` a Learner in b2. `pubpack` is
 * published to everyone, `asgpack` is assigned to b1, `drfpack` is a draft.
 */
useRulesEnvironment("demo-learning-os-tests");

const DAY = 86_400_000;
const tessa = { uid: "tessa" };
const open = (over: Partial<NewTest> = {}): NewTest => ({
  title: "Chapter 4 test",
  packId: "pubpack",
  version: 1,
  batchIds: ["b1"],
  questionIds: ["q-1", "q-2"],
  opensAt: Date.now() - DAY,
  closesAt: Date.now() + DAY,
  durationMinutes: 40,
  showResults: true,
  ...over,
});
const make = (over: Partial<NewTest> = {}) => createTest(dbOf("tessa"), tessa, W, open(over));
const input = (over: Partial<SubmissionInput> = {}): SubmissionInput => ({ answers: { "q-1": "a", "q-2": "because" }, flags: ["q-2"], deviceGrades: { "q-2": { earned: 1, available: 3, confidence: 0.8 } }, startedAt: Date.now() - 5000, deviceSubmittedAt: Date.now() - 1000, ...over });
const denied = (promise: Promise<unknown>) => expect(promise).rejects.toMatchObject({ code: "denied" });
const subRef = (uid: string, tid: string) => (db: ReturnType<typeof dbOf>) => doc(db, `workspaces/${W}/tests/${tid}/submissions/${uid}`);
const testRef = (db: ReturnType<typeof dbOf>, tid: string) => doc(db, `workspaces/${W}/tests/${tid}`);

describe("creating a test", () => {
  it("lets staff build one from a published version for batches that can read the pack", async () => {
    const id = await make();
    expect((await getTest(dbOf("tessa"), W, id))?.questionIds).toEqual(["q-1", "q-2"]);
    expect((await listTests(dbOf("tessa"), W)).map((t) => t.id)).toEqual([id]);
    await assertSucceeds(createTest(dbOf("olive"), { uid: "olive" }, W, open({ packId: "asgpack" })));
  });

  it("refuses a learner, a guest and a stranger", async () => {
    await denied(createTest(dbOf("lena"), { uid: "lena" }, W, open()));
    await denied(createTest(dbFor("guest"), { uid: "gus" }, W, open()));
    await denied(createTest(dbOf("otto"), { uid: "otto" }, W, open()));
  });

  it("refuses a draft version, a version that is not published, and batches the pack does not reach", async () => {
    await denied(make({ packId: "drfpack" }));
    await denied(make({ version: 2 }));
    await denied(make({ packId: "asgpack", batchIds: ["b2"] }));
  });

  it("refuses a window that ends before it starts, and an empty test, before anything is sent", async () => {
    await expect(make({ opensAt: Date.now() + 2 * DAY })).rejects.toMatchObject({ code: "invalid" });
    await expect(make({ questionIds: [] })).rejects.toMatchObject({ code: "invalid" });
  });

  it("refuses a forged author, an unknown field and a window the rules see as backwards", async () => {
    const db = dbOf("tessa");
    const good = { title: "T", packId: "pubpack", version: 1, batchIds: ["b1"], questionIds: ["q-1"], opensAt: Timestamp.fromMillis(Date.now() - DAY), closesAt: Timestamp.fromMillis(Date.now() + DAY), durationMinutes: 30, showResults: true, createdBy: "tessa", createdAt: serverTimestamp() };
    await assertSucceeds(setDoc(testRef(db, "ok-test"), good));
    await assertFails(setDoc(testRef(db, "forged"), { ...good, createdBy: "olive" }));
    await assertFails(setDoc(testRef(db, "extra"), { ...good, graded: true }));
    await assertFails(setDoc(testRef(db, "backwards"), { ...good, opensAt: Timestamp.fromMillis(Date.now() + 3 * DAY) }));
    await assertFails(setDoc(testRef(db, "old-clock"), { ...good, createdAt: Timestamp.fromMillis(1) }));
    await assertFails(setDoc(testRef(db, "too-long"), { ...good, durationMinutes: 601 }));
  });

  it("does not let staff change which pack, version or questions a test uses", async () => {
    const id = await make();
    const db = dbOf("tessa");
    await assertSucceeds(updateDoc(testRef(db, id), { title: "Renamed", durationMinutes: 50 }));
    await assertFails(updateDoc(testRef(db, id), { questionIds: ["q-9"] }));
    await assertFails(updateDoc(testRef(db, id), { packId: "asgpack" }));
    await assertFails(updateDoc(testRef(db, id), { version: 2 }));
  });
});

describe("reading tests", () => {
  it("shows a learner only the tests of their own batches", async () => {
    const mine = await make();
    await make({ title: "Other batch", batchIds: ["b2"] });
    expect((await listMyTests(dbOf("lena"), W, ["b1"])).map((t) => t.id)).toEqual([mine]);
    expect((await listMyTests(dbOf("liam"), W, ["b2"])).map((t) => t.title)).toEqual(["Other batch"]);
    expect(await getTest(dbOf("lena"), W, mine)).not.toBeNull();
    await expect(getTest(dbOf("liam"), W, mine)).rejects.toMatchObject({ code: "permission-denied" });
    await assertFails(getDocs(collection(dbOf("lena"), `workspaces/${W}/tests`)));
    await assertFails(getDocs(collection(dbFor("anon"), `workspaces/${W}/tests`)));
  });

  it("lets staff delete a test and no one else", async () => {
    const id = await make();
    await denied(deleteTest(dbOf("lena"), W, id));
    await assertSucceeds(deleteTest(dbOf("tessa"), W, id));
  });
});

describe("submitting", () => {
  it("lets a learner of the batch send one submission, and a retry reads as already sent", async () => {
    const id = await make();
    expect(await sendSubmission(dbOf("lena"), W, id, "lena", input())).toBe("sent");
    expect(await sendSubmission(dbOf("lena"), W, id, "lena", input())).toBe("already-sent");
    const mine = await getMySubmission(dbOf("lena"), W, id, "lena");
    expect(mine?.answers["q-1"]).toBe("a");
    expect(mine?.flags).toEqual(["q-2"]);
    expect(mine?.submittedAt).toBeGreaterThan(0);
    expect(mine?.review).toEqual({});
  });

  it("refuses a learner of another batch, a teacher, a guest, and a submission in someone else's name", async () => {
    const id = await make();
    await denied(sendSubmission(dbOf("liam"), W, id, "liam", input()));
    await denied(sendSubmission(dbOf("tessa"), W, id, "tessa", input()));
    await denied(sendSubmission(dbFor("guest"), W, id, "gus", input()));
    await denied(sendSubmission(dbOf("lena"), W, id, "liam", input()));
    await assertFails(setDoc(subRef("lena", id)(dbOf("lena")), { uid: "liam", answers: {}, startedAt: 1, deviceSubmittedAt: 2, submittedAt: serverTimestamp() }));
  });

  it("refuses a submission with a review in it, an unknown field, or a time the learner chose", async () => {
    const id = await make();
    const db = dbOf("lena");
    const base = { uid: "lena", answers: { "q-1": "a" }, startedAt: 1, deviceSubmittedAt: 2 };
    await assertFails(setDoc(subRef("lena", id)(db), { ...base, submittedAt: serverTimestamp(), review: { "q-2": { mark: 3, max: 3, at: 1 } }, reviewedAt: serverTimestamp() }));
    await assertFails(setDoc(subRef("lena", id)(db), { ...base, submittedAt: serverTimestamp(), score: 40 }));
    await assertFails(setDoc(subRef("lena", id)(db), { ...base, submittedAt: Timestamp.fromMillis(Date.now() - 5 * DAY) }));
    await assertSucceeds(setDoc(subRef("lena", id)(db), { ...base, submittedAt: serverTimestamp() }));
  });

  it("is closed before the test opens, and a week after it closed", async () => {
    const future = await make({ opensAt: Date.now() + DAY, closesAt: Date.now() + 2 * DAY });
    await denied(sendSubmission(dbOf("lena"), W, future, "lena", input()));
    const justClosed = await make({ opensAt: Date.now() - 3 * DAY, closesAt: Date.now() - DAY });
    expect(await sendSubmission(dbOf("lena"), W, justClosed, "lena", input())).toBe("sent");
    const longClosed = await make({ opensAt: Date.now() - 30 * DAY, closesAt: Date.now() - 10 * DAY });
    await denied(sendSubmission(dbOf("lena"), W, longClosed, "lena", input()));
  });

  it("never lets the learner change their submission afterwards, or add their own review", async () => {
    const id = await make();
    await sendSubmission(dbOf("lena"), W, id, "lena", input());
    const ref = subRef("lena", id)(dbOf("lena"));
    await assertFails(updateDoc(ref, { answers: { "q-1": "b" } }));
    await assertFails(updateDoc(ref, { review: { "q-2": { mark: 3, max: 3, at: 1 } }, reviewedAt: serverTimestamp() }));
    await assertFails(setDoc(ref, { uid: "lena", answers: {}, startedAt: 1, deviceSubmittedAt: 2, submittedAt: serverTimestamp() }));
  });
});

describe("reading submissions", () => {
  it("shows a learner only their own, and staff all of them", async () => {
    const id = await make({ batchIds: ["b1"] });
    await sendSubmission(dbOf("lena"), W, id, "lena", input());
    expect(await getMySubmission(dbOf("lena"), W, id, "lena")).not.toBeNull();
    await denied(getMySubmission(dbOf("liam"), W, id, "lena"));
    await assertFails(getDocs(collection(dbOf("liam"), `workspaces/${W}/tests/${id}/submissions`)));
    await assertFails(getDocs(collection(dbOf("lena"), `workspaces/${W}/tests/${id}/submissions`)));
    expect((await listSubmissions(dbOf("tessa"), W, id)).map((s) => s.uid)).toEqual(["lena"]);
    await assertFails(getDocs(collection(dbFor("anon"), `workspaces/${W}/tests/${id}/submissions`)));
  });
});

describe("confirming marks", () => {
  const entry = { mark: 2, max: 3, feedback: "Good method.", at: Date.now() };

  it("lets staff add a confirmed mark, which the learner then reads, and keeps the learner's answers as they were", async () => {
    const id = await make();
    await sendSubmission(dbOf("lena"), W, id, "lena", input());
    await confirmMark(dbOf("tessa"), W, id, "lena", "q-2", entry);
    const seen = await getMySubmission(dbOf("lena"), W, id, "lena");
    expect(seen?.review["q-2"]).toMatchObject({ mark: 2, max: 3, feedback: "Good method." });
    expect(seen?.reviewedAt).toBeGreaterThan(0);
    expect(seen?.answers).toEqual({ "q-1": "a", "q-2": "because" });
    // A second confirmation changes the mark and leaves the first question's.
    await confirmMark(dbOf("tessa"), W, id, "lena", "q-1", { ...entry, mark: 0, max: 1 });
    await confirmMark(dbOf("tessa"), W, id, "lena", "q-2", { ...entry, mark: 3 });
    const after = await getMySubmission(dbOf("tessa"), W, id, "lena");
    expect(after?.review["q-1"]).toMatchObject({ mark: 0 });
    expect(after?.review["q-2"]).toMatchObject({ mark: 3 });
  });

  it("refuses a learner, another learner and a stranger", async () => {
    const id = await make();
    await sendSubmission(dbOf("lena"), W, id, "lena", input());
    await denied(confirmMark(dbOf("lena"), W, id, "lena", "q-2", entry));
    await denied(confirmMark(dbOf("liam"), W, id, "lena", "q-2", entry));
    await denied(confirmMark(dbOf("otto"), W, id, "lena", "q-2", entry));
  });

  it("refuses a mark outside the question's marks before it is sent", async () => {
    const id = await make();
    await sendSubmission(dbOf("lena"), W, id, "lena", input());
    await expect(confirmMark(dbOf("tessa"), W, id, "lena", "q-2", { ...entry, mark: 4 })).rejects.toMatchObject({ code: "invalid" });
    await expect(confirmMark(dbOf("tessa"), W, id, "lena", "q-2", { ...entry, mark: 1.5 })).rejects.toMatchObject({ code: "invalid" });
  });

  it("does not let staff rewrite the answers, or stamp a review with a time of their choosing", async () => {
    const id = await make();
    await sendSubmission(dbOf("lena"), W, id, "lena", input());
    const ref = subRef("lena", id)(dbOf("tessa"));
    await assertFails(updateDoc(ref, { answers: { "q-1": "b" } }));
    await assertFails(updateDoc(ref, { review: { "q-2": entry } }));
    await assertFails(updateDoc(ref, { review: { "q-2": entry }, reviewedAt: Timestamp.fromMillis(5) }));
    await assertFails(updateDoc(ref, { review: { "q-2": entry }, reviewedAt: serverTimestamp(), deviceGrades: {} }));
    await assertSucceeds(updateDoc(ref, { review: { "q-2": entry }, reviewedAt: serverTimestamp() }));
  });
});
