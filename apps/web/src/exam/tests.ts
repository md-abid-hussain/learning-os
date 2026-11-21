import { FieldPath, Timestamp, collection, deleteDoc, doc, getDoc, getDocFromServer, getDocs, getDocsFromServer, query, serverTimestamp, setDoc, updateDoc, where, type Firestore } from "firebase/firestore";
import { newToken } from "@learning-os/schema";
import { GroupError, type Person } from "../workspace/groups";
import type { ReviewEntry } from "./scoring";

/*
 * Tests and their submissions on the server (screen specs S4.5, S4.6, S4.7). Relative imports only, so the rules tests can
 * run these functions against the emulator.
 */

const TIMEOUT_MS = 15_000;
const codeOf = (error: unknown): string | undefined => (typeof error === "object" && error !== null ? (error as { code?: string }).code : undefined);

async function run<T>(work: () => Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new GroupError("offline")), TIMEOUT_MS);
  });
  try {
    return await Promise.race([work(), deadline]);
  } catch (error) {
    if (error instanceof GroupError) throw error;
    throw new GroupError(codeOf(error) === "permission-denied" ? "denied" : "offline", { cause: error });
  } finally {
    clearTimeout(timer);
  }
}

/** A test as the app uses it: times in epoch milliseconds. */
export interface TestRow {
  id: string;
  title: string;
  packId: string;
  version: number;
  batchIds: string[];
  questionIds: string[];
  opensAt: number;
  closesAt: number;
  durationMinutes: number;
  showResults: boolean;
  createdBy: string;
  createdAt: number | null;
}

export interface NewTest {
  title: string;
  packId: string;
  version: number;
  batchIds: string[];
  questionIds: string[];
  opensAt: number;
  closesAt: number;
  durationMinutes: number;
  showResults: boolean;
}

const ms = (value: unknown): number => (value instanceof Timestamp ? value.toMillis() : 0);

const toRow = (id: string, d: { get(field: string): unknown }): TestRow => ({
  id,
  title: String(d.get("title")),
  packId: String(d.get("packId")),
  version: Number(d.get("version")),
  batchIds: (d.get("batchIds") as string[] | undefined) ?? [],
  questionIds: (d.get("questionIds") as string[] | undefined) ?? [],
  opensAt: ms(d.get("opensAt")),
  closesAt: ms(d.get("closesAt")),
  durationMinutes: Number(d.get("durationMinutes")),
  showResults: d.get("showResults") === true,
  createdBy: String(d.get("createdBy")),
  createdAt: (d.get("createdAt") as Timestamp | undefined)?.toMillis() ?? null,
});

/** Create a test from a published version. The rules refuse a draft version, or batches that cannot read the pack. */
export function createTest(db: Firestore, person: Person, workspaceId: string, test: NewTest): Promise<string> {
  const valid =
    test.title.trim() !== "" &&
    test.questionIds.length > 0 &&
    test.batchIds.length > 0 &&
    test.opensAt < test.closesAt &&
    test.durationMinutes >= 1;
  if (!valid) return Promise.reject(new GroupError("invalid"));
  return run(async () => {
    const id = newToken();
    await setDoc(doc(db, "workspaces", workspaceId, "tests", id), {
      title: test.title.trim().slice(0, 120),
      packId: test.packId,
      version: test.version,
      batchIds: test.batchIds.slice(0, 50),
      questionIds: test.questionIds.slice(0, 200),
      opensAt: Timestamp.fromMillis(test.opensAt),
      closesAt: Timestamp.fromMillis(test.closesAt),
      durationMinutes: Math.min(600, Math.floor(test.durationMinutes)),
      showResults: test.showResults,
      createdBy: person.uid,
      createdAt: serverTimestamp(),
    });
    return id;
  });
}

/** Every test of the workspace (staff), newest first. */
export function listTests(db: Firestore, workspaceId: string): Promise<TestRow[]> {
  return run(async () => {
    const snap = await getDocsFromServer(collection(db, "workspaces", workspaceId, "tests"));
    return snap.docs.map((d) => toRow(d.id, d)).sort((a, b) => b.opensAt - a.opensAt);
  });
}

/**
 * The tests of the learner's batches. Reads the server when it can and falls back to what this device already holds, so the
 * list still opens offline.
 */
export async function listMyTests(db: Firestore, workspaceId: string, batchIds: string[]): Promise<TestRow[]> {
  if (batchIds.length === 0) return [];
  const q = query(collection(db, "workspaces", workspaceId, "tests"), where("batchIds", "array-contains-any", batchIds.slice(0, 30)));
  const snap = await getDocs(q);
  return snap.docs.map((d) => toRow(d.id, d)).sort((a, b) => a.opensAt - b.opensAt);
}

export async function getTest(db: Firestore, workspaceId: string, testId: string): Promise<TestRow | null> {
  const snap = await getDoc(doc(db, "workspaces", workspaceId, "tests", testId));
  return snap.exists() ? toRow(snap.id, snap) : null;
}

export const deleteTest = (db: Firestore, workspaceId: string, testId: string) => run(() => deleteDoc(doc(db, "workspaces", workspaceId, "tests", testId)));

/** What a device sends when a learner has submitted. */
export interface SubmissionInput {
  answers: Record<string, string>;
  flags: string[];
  /** Provisional marks from the device for written answers, by question id (may be empty). */
  deviceGrades: Record<string, unknown>;
  startedAt: number;
  deviceSubmittedAt: number;
}

export interface SubmissionRow {
  uid: string;
  answers: Record<string, string>;
  deviceGrades: Record<string, unknown>;
  flags: string[];
  startedAt: number;
  deviceSubmittedAt: number;
  submittedAt: number | null;
  review: Record<string, unknown>;
  reviewedAt: number | null;
}

/** Only strings count as answers, and only objects as marks: the rules cannot check map values, so a reader never trusts them. */
const onlyStrings = (value: unknown): Record<string, string> =>
  typeof value === "object" && value !== null ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, typeof v === "string" ? v : ""])) : {};
const onlyObjects = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null ? Object.fromEntries(Object.entries(value).filter(([, v]) => typeof v === "object" && v !== null)) : {};

export const toSubmission = (uid: string, d: { get(field: string): unknown }): SubmissionRow => ({
  uid,
  answers: onlyStrings(d.get("answers")),
  deviceGrades: onlyObjects(d.get("deviceGrades")),
  flags: Array.isArray(d.get("flags")) ? (d.get("flags") as unknown[]).filter((f): f is string => typeof f === "string") : [],
  startedAt: Number(d.get("startedAt") ?? 0),
  deviceSubmittedAt: Number(d.get("deviceSubmittedAt") ?? 0),
  submittedAt: (d.get("submittedAt") as Timestamp | undefined)?.toMillis() ?? null,
  review: onlyObjects(d.get("review")),
  reviewedAt: (d.get("reviewedAt") as Timestamp | undefined)?.toMillis() ?? null,
});

/** A copy with no `undefined` anywhere (Firestore refuses it). */
const clean = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/**
 * Send a learner's submission. It is written once and never changes, so a retry after the first write got through is refused
 * by the rules: that is read as "already uploaded", not as a failure.
 */
export async function sendSubmission(db: Firestore, workspaceId: string, testId: string, uid: string, input: SubmissionInput): Promise<"sent" | "already-sent"> {
  const ref = doc(db, "workspaces", workspaceId, "tests", testId, "submissions", uid);
  try {
    await run(() =>
      setDoc(ref, {
        uid,
        answers: input.answers,
        ...(Object.keys(input.deviceGrades).length > 0 ? { deviceGrades: clean(input.deviceGrades) } : {}),
        ...(input.flags.length > 0 ? { flags: input.flags } : {}),
        startedAt: Math.max(0, Math.floor(input.startedAt)),
        deviceSubmittedAt: Math.max(0, Math.floor(input.deviceSubmittedAt)),
        submittedAt: serverTimestamp(),
      }),
    );
    return "sent";
  } catch (error) {
    if (!(error instanceof GroupError) || error.code !== "denied") throw error;
    // Denied: either it is already there (a retry), or the learner may not submit (window over, not in the batch).
    const existing = await run(() => getDocFromServer(ref)).catch(() => null);
    if (existing?.exists()) return "already-sent";
    throw error;
  }
}

/** The learner's own submission, with the teacher's review when there is one. Null when none was sent. */
export function getMySubmission(db: Firestore, workspaceId: string, testId: string, uid: string): Promise<SubmissionRow | null> {
  return run(async () => {
    const snap = await getDocFromServer(doc(db, "workspaces", workspaceId, "tests", testId, "submissions", uid));
    return snap.exists() ? toSubmission(uid, snap) : null;
  });
}

/** Every submission of a test (staff). */
export function listSubmissions(db: Firestore, workspaceId: string, testId: string): Promise<SubmissionRow[]> {
  return run(async () => {
    const snap = await getDocsFromServer(collection(db, "workspaces", workspaceId, "tests", testId, "submissions"));
    return snap.docs.map((d) => toSubmission(d.id, d)).sort((a, b) => (a.submittedAt ?? 0) - (b.submittedAt ?? 0));
  });
}

/** Confirm the mark for one written answer. Only the review and its time change. */
export function confirmMark(db: Firestore, workspaceId: string, testId: string, learnerUid: string, questionId: string, entry: ReviewEntry): Promise<void> {
  if (!Number.isInteger(entry.mark) || entry.mark < 0 || entry.mark > entry.max) return Promise.reject(new GroupError("invalid"));
  const value: ReviewEntry = { mark: entry.mark, max: entry.max, at: entry.at, ...(entry.feedback?.trim() ? { feedback: entry.feedback.trim().slice(0, 1000) } : {}) };
  return run(() =>
    updateDoc(doc(db, "workspaces", workspaceId, "tests", testId, "submissions", learnerUid), new FieldPath("review", questionId), value, "reviewedAt", serverTimestamp()),
  );
}
