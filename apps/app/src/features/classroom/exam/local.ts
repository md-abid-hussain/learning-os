import Dexie, { type Table } from "dexie";
import type { TestRow } from "./tests";

/**
 * What a test needs on the device so it runs with the network off: the test itself (downloaded before it opens) and the
 * learner's attempt (answers saved as they go). Its own IndexedDB database, so it never touches the packs' or the learner
 * model's upgrades. A browser with no IndexedDB falls back to memory.
 */

export interface StoredTest extends TestRow {
  key: string;
  workspaceId: string;
  savedAt: number;
}

export interface Attempt {
  key: string;
  workspaceId: string;
  testId: string;
  uid: string;
  startedAt: number;
  answers: Record<string, string>;
  flags: string[];
  /** Epoch milliseconds when the learner (or the timer) submitted; null while answering. */
  submittedAt: number | null;
  /** Provisional marks for written answers, by question id. */
  deviceGrades: Record<string, unknown>;
  /** Whether this device had a local model when it marked, or null before marking ran. */
  hadLocalModel: boolean | null;
  /** True once the server has the submission. */
  synced: boolean;
  /** What the teacher confirmed, as last read from the server. */
  review: Record<string, unknown>;
  updatedAt: number;
}

export interface ExamStore {
  putTest(workspaceId: string, test: TestRow, now: number): Promise<void>;
  getTest(workspaceId: string, testId: string): Promise<StoredTest | null>;
  listTests(workspaceId: string): Promise<StoredTest[]>;
  getAttempt(workspaceId: string, testId: string, uid: string): Promise<Attempt | null>;
  putAttempt(attempt: Attempt): Promise<void>;
  listAttempts(workspaceId: string, uid: string): Promise<Attempt[]>;
  /** Everything one person answered on this device (their attempts; the downloaded tests are the class's, not theirs). */
  removeAttempts(uid: string): Promise<void>;
  /** Whether this person has an attempt the server does not have yet (in progress, or submitted offline). */
  hasUnsynced(uid: string): Promise<boolean>;
}

export const testKey = (workspaceId: string, testId: string) => `${workspaceId}~${testId}`;
export const attemptKey = (workspaceId: string, testId: string, uid: string) => `${workspaceId}~${testId}~${uid}`;

export function newAttempt(workspaceId: string, testId: string, uid: string, now: number): Attempt {
  return { key: attemptKey(workspaceId, testId, uid), workspaceId, testId, uid, startedAt: now, answers: {}, flags: [], submittedAt: null, deviceGrades: {}, hadLocalModel: null, synced: false, review: {}, updatedAt: now };
}

export class MemoryExamStore implements ExamStore {
  private readonly tests = new Map<string, StoredTest>();
  private readonly attempts = new Map<string, Attempt>();

  async putTest(workspaceId: string, test: TestRow, now: number) {
    this.tests.set(testKey(workspaceId, test.id), { ...test, key: testKey(workspaceId, test.id), workspaceId, savedAt: now });
  }
  async getTest(workspaceId: string, testId: string) {
    return this.tests.get(testKey(workspaceId, testId)) ?? null;
  }
  async listTests(workspaceId: string) {
    return [...this.tests.values()].filter((t) => t.workspaceId === workspaceId);
  }
  async getAttempt(workspaceId: string, testId: string, uid: string) {
    const found = this.attempts.get(attemptKey(workspaceId, testId, uid));
    return found ? structuredClone(found) : null;
  }
  async putAttempt(attempt: Attempt) {
    this.attempts.set(attempt.key, structuredClone(attempt));
  }
  async listAttempts(workspaceId: string, uid: string) {
    return [...this.attempts.values()].filter((a) => a.workspaceId === workspaceId && a.uid === uid).map((a) => structuredClone(a));
  }
  async removeAttempts(uid: string) {
    for (const [key, a] of this.attempts) if (a.uid === uid) this.attempts.delete(key);
  }
  async hasUnsynced(uid: string) {
    return [...this.attempts.values()].some((a) => a.uid === uid && !a.synced);
  }
}

class ExamDb extends Dexie {
  tests!: Table<StoredTest, string>;
  attempts!: Table<Attempt, string>;
  constructor(name: string) {
    super(name);
    this.version(1).stores({ tests: "key, workspaceId", attempts: "key, [workspaceId+uid]" });
  }
}

export class DexieExamStore implements ExamStore {
  private readonly db: ExamDb;
  constructor(name = "learning-os-exams") {
    this.db = new ExamDb(name);
  }
  async putTest(workspaceId: string, test: TestRow, now: number) {
    await this.db.tests.put({ ...test, key: testKey(workspaceId, test.id), workspaceId, savedAt: now });
  }
  async getTest(workspaceId: string, testId: string) {
    return (await this.db.tests.get(testKey(workspaceId, testId))) ?? null;
  }
  listTests(workspaceId: string) {
    return this.db.tests.where("workspaceId").equals(workspaceId).toArray();
  }
  async getAttempt(workspaceId: string, testId: string, uid: string) {
    return (await this.db.attempts.get(attemptKey(workspaceId, testId, uid))) ?? null;
  }
  async putAttempt(attempt: Attempt) {
    await this.db.attempts.put(attempt);
  }
  listAttempts(workspaceId: string, uid: string) {
    return this.db.attempts.where("[workspaceId+uid]").equals([workspaceId, uid]).toArray();
  }
  async removeAttempts(uid: string) {
    await this.db.attempts.filter((a) => a.uid === uid).delete();
  }
  async hasUnsynced(uid: string) {
    return (await this.db.attempts.filter((a) => a.uid === uid && !a.synced).count()) > 0;
  }
}

let store: ExamStore | null = null;
export function getExamStore(): ExamStore {
  store ??= typeof indexedDB === "undefined" ? new MemoryExamStore() : new DexieExamStore();
  return store;
}
export function setExamStore(next: ExamStore | null): void {
  store = next;
}
