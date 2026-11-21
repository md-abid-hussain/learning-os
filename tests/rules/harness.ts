import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { Bytes, doc, serverTimestamp, setDoc, Timestamp, type Firestore } from "firebase/firestore";

export { assertFails, assertSucceeds };

/** Who is calling. `owner`..`learner2` are members of workspace W; `other` owns a different workspace X. */
export type Actor = "owner" | "admin" | "teacher" | "learner" | "learner2" | "other" | "guest" | "anon";
export const ACTORS: Actor[] = ["owner", "admin", "teacher", "learner", "learner2", "other", "guest", "anon"];
export const UID: Record<Actor, string> = {
  owner: "olive",
  admin: "adam",
  teacher: "tessa",
  learner: "lena",
  learner2: "liam",
  other: "otto",
  guest: "gus",
  anon: "anon-visitor",
};

/** Two group workspaces with random-looking ids. */
export const W = "WorkspaceAAAAAAAAAAAA";
export const X = "WorkspaceXXXXXXXXXXXX";

// 22-character invite codes and share tokens.
export const INV_LEARNER = "InviteLearnerAAAAAAAAA";
export const INV_TEACHER = "InviteTeacherAAAAAAAAA";
export const INV_ADMIN = "InviteAdminAAAAAAAAAAA";
export const INV_B1 = "InviteBatchOneAAAAAAAA";
export const INV_EXPIRED = "InviteExpiredAAAAAAAAA";
export const INV_FULL = "InviteExhaustedAAAAAAA";
export const INV_OFF = "InviteDisabledAAAAAAAA";
export const INV_NEW = "InviteBrandNewAAAAAAAA";
export const SHARE = "ShareTokenAAAAAAAAAAAAA";
export const SHARE_NEW = "ShareTokenNewAAAAAAAAA";

export const HEX = "a".repeat(64);
export const CHUNK_MAX = 900 * 1024;

let env: RulesTestEnvironment;
export const environment = () => env;

// One Firestore instance per caller per test: a batch and the documents it writes must share an instance.
const instances = new Map<string, Firestore>();
const cached = (key: string, make: () => Firestore): Firestore => {
  let db = instances.get(key);
  if (!db) {
    db = make();
    instances.set(key, db);
  }
  return db;
};

export function dbFor(actor: Actor): Firestore {
  if (actor === "anon") return cached("anon", () => env.unauthenticatedContext().firestore() as unknown as Firestore);
  if (actor === "guest") {
    return cached("guest", () =>
      env.authenticatedContext(UID.guest, { firebase: { sign_in_provider: "anonymous" } }).firestore() as unknown as Firestore,
    );
  }
  return dbOf(UID[actor]);
}

export const dbOf = (uid: string): Firestore =>
  cached(`uid:${uid}`, () => env.authenticatedContext(uid).firestore() as unknown as Firestore);

const past = () => Timestamp.fromDate(new Date("2020-01-01T00:00:00Z"));
const future = (days: number) => Timestamp.fromDate(new Date(Date.now() + days * 86400_000));
export { past, future };

// ---------------------------------------------------------------- valid document builders (writes)

export const wsData = (over: Record<string, unknown> = {}) => ({
  name: "Class 8",
  type: "group",
  ownerUid: "olive",
  plan: "free",
  createdAt: serverTimestamp(),
  ...over,
});
export const memberData = (role: string, over: Record<string, unknown> = {}) => ({
  role,
  batchIds: [] as string[],
  joinedAt: serverTimestamp(),
  ...over,
});
export const inviteData = (over: Record<string, unknown> = {}) => ({
  role: "learner",
  batchIds: [] as string[],
  expiresAt: future(7),
  maxUses: 5,
  uses: 0,
  disabled: false,
  createdBy: "olive",
  createdAt: serverTimestamp(),
  workspaceName: "Class 8",
  ...over,
});
export const batchData = (over: Record<string, unknown> = {}) => ({
  name: "Batch",
  courseIds: [] as string[],
  createdBy: "olive",
  createdAt: serverTimestamp(),
  ...over,
});
export const sourceData = (over: Record<string, unknown> = {}) => ({
  title: "Chapter 1",
  kind: "pdf",
  outline: [{ h: "Intro" }],
  createdBy: "olive",
  createdAt: serverTimestamp(),
  updatedAt: serverTimestamp(),
  ...over,
});
export const packData = (over: Record<string, unknown> = {}) => ({
  title: "Linear equations",
  subjectProfile: "school",
  level: "Class 8",
  language: "en",
  currentVersion: 0,
  visibility: "draft",
  assignedBatchIds: [] as string[],
  createdBy: "olive",
  createdAt: serverTimestamp(),
  updatedAt: serverTimestamp(),
  ...over,
});
export const versionData = (version: number, over: Record<string, unknown> = {}) => ({
  version,
  status: "draft",
  schemaVersion: 1,
  conceptCount: 2,
  questionCount: 4,
  chunkIds: ["concepts-0"],
  conceptIndex: [] as unknown[],
  createdBy: "olive",
  createdAt: serverTimestamp(),
  ...over,
});
export const chunkData = (size = 10, over: Record<string, unknown> = {}) => ({
  type: "concepts",
  index: 0,
  payload: Bytes.fromUint8Array(new Uint8Array(size)),
  bytes: size,
  checksum: HEX,
  createdAt: serverTimestamp(),
  ...over,
});
export const assignmentData = (over: Record<string, unknown> = {}) => ({
  packId: "pubpack",
  version: 1,
  batchIds: ["b1"],
  createdBy: "olive",
  createdAt: serverTimestamp(),
  ...over,
});
/** A progress summary document: the learner model's ProgressSummary plus uid and updatedAt. */
export const progressData = (uid: string, packId = "pubpack", over: Record<string, unknown> = {}) => ({
  uid,
  v: 1,
  modelVersion: 1,
  packId,
  asOf: Date.now(),
  mastery: { c1: { level: 1, score: 0.5, attempts: 3, correct: 2, partial: 0, incorrect: 1, hintsUsed: 0, lastSeen: Date.now() } },
  counts: { events: 3, attempts: 3, correct: 2, partial: 0, incorrect: 1, hintsUsed: 0, solutionsViewed: 0, cardReviews: 0, cardsDue: 0, activeDays: 1, conceptsStarted: 1, conceptsSecure: 0 },
  lastActive: Date.now(),
  updatedAt: serverTimestamp(),
  ...over,
});
export const shareData = (over: Record<string, unknown> = {}) => ({
  wid: W,
  pid: "pubpack",
  version: 1,
  createdBy: "olive",
  createdAt: serverTimestamp(),
  ...over,
});
export const profileData = (over: Record<string, unknown> = {}) => ({
  displayName: "Lena",
  settings: { theme: "dark" },
  createdAt: serverTimestamp(),
  updatedAt: serverTimestamp(),
  ...over,
});
export const deviceData = (over: Record<string, unknown> = {}) => ({
  name: "Laptop",
  platform: "web",
  capabilities: { localModel: "ready", contextTokens: 4096 },
  lastSeen: serverTimestamp(),
  createdAt: serverTimestamp(),
  ...over,
});
export const eventsData = (count = 2, over: Record<string, unknown> = {}) => ({
  schemaVersion: 1,
  deviceId: "d1",
  startedAt: 0,
  endedAt: count,
  events: Array.from({ length: count }, (_, i) => ({ v: 1, id: `e${i}`, ts: i, deviceId: "d1", packId: "pubpack", conceptId: "c1", type: "answered", outcome: "correct" })),
  eventCount: count,
  createdAt: serverTimestamp(),
  ...over,
});
/** A learner-model Snapshot (format 1) for one pack; `stateOver` changes fields of its `state`. */
export const snapshotData = (packId = "pubpack", over: Record<string, unknown> = {}, stateOver: Record<string, unknown> = {}) => ({
  format: 1,
  modelVersion: 1,
  packId,
  eventWatermark: { ts: 1, deviceId: "d1", id: "e1" },
  eventCount: 1,
  state: {
    modelVersion: 1,
    packId,
    config: { tzOffsetMinutes: 0 },
    concepts: { c1: { attempts: 1 } },
    cards: {},
    days: { "20443": { events: 1 } },
    eventCount: 1,
    eventWatermark: { ts: 1, deviceId: "d1", id: "e1" },
    recentIds: ["e1"],
    ...stateOver,
  },
  ...over,
});
export const stateData = (over: Record<string, unknown> = {}) => {
  const packId = (over.packId as string | undefined) ?? "pubpack";
  return {
    packId,
    workspaceId: W,
    snapshot: snapshotData(packId),
    schemaVersion: 1,
    updatedAt: serverTimestamp(),
    ...over,
  };
};
export const noteData = (over: Record<string, unknown> = {}) => ({
  kind: "note",
  body: "my private note",
  packId: "pubpack",
  createdAt: serverTimestamp(),
  updatedAt: serverTimestamp(),
  ...over,
});
export const usageData = (over: Record<string, unknown> = {}) => ({
  deviceCalls: 3,
  cloudCalls: 1,
  inTokensEst: 100,
  outTokensEst: 50,
  costEstMicros: 0,
  updatedAt: serverTimestamp(),
  ...over,
});

// ---------------------------------------------------------------- seeding

/** Plain (non-sentinel) copy of a builder's output, for writing with security rules disabled. */
function stamped<T extends Record<string, unknown>>(data: T): T {
  const now = Timestamp.now();
  return Object.fromEntries(
    Object.entries(data).map(([k, v]) => [k, v && typeof v === "object" && "_methodName" in (v as object) ? now : v]),
  ) as T;
}

/** The world every test starts from: workspace W with one member of each role, content, and a stranger. */
export async function seed(): Promise<void> {
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore() as unknown as Firestore;
    const put = (path: string, data: Record<string, unknown>) => setDoc(doc(db, path), stamped(data));

    await put(`workspaces/${W}`, wsData({ policy: { allowLinkSharing: true, deviceOnly: false } }));
    await put(`workspaces/${X}`, wsData({ name: "Other school", ownerUid: "otto" }));
    await put(`workspaces/${W}/members/olive`, memberData("owner", { uid: "olive" }));
    await put(`workspaces/${W}/members/adam`, memberData("admin", { uid: "adam" }));
    await put(`workspaces/${W}/members/tessa`, memberData("teacher", { uid: "tessa", batchIds: ["b1"] }));
    await put(`workspaces/${W}/members/lena`, memberData("learner", { uid: "lena", batchIds: ["b1"] }));
    await put(`workspaces/${W}/members/liam`, memberData("learner", { uid: "liam", batchIds: ["b2"] }));
    await put(`workspaces/${X}/members/otto`, memberData("owner", { uid: "otto" }));

    await put(`workspaces/${W}/batches/b1`, batchData({ name: "Batch 1" }));
    await put(`workspaces/${W}/batches/b2`, batchData({ name: "Batch 2" }));
    await put(`workspaces/${W}/sources/s1`, sourceData());

    for (const [pid, over] of [
      ["pubpack", { visibility: "published", currentVersion: 1 }],
      ["asgpack", { visibility: "assigned", currentVersion: 1, assignedBatchIds: ["b1"] }],
      ["drfpack", {}],
    ] as const) {
      await put(`workspaces/${W}/packs/${pid}`, packData(over));
      const published = pid !== "drfpack";
      await put(
        `workspaces/${W}/packs/${pid}/versions/1`,
        versionData(1, published ? { status: "published", publishedAt: serverTimestamp(), checksum: HEX } : {}),
      );
      await put(`workspaces/${W}/packs/${pid}/versions/1/chunks/concepts-0`, chunkData());
    }
    // A pack with a retired version 1 and published versions 2 and 3 (3 is the current one).
    await put(`workspaces/${W}/packs/retpack`, packData({ visibility: "published", currentVersion: 3 }));
    for (const [v, status] of [[1, "retired"], [2, "published"], [3, "published"]] as const) {
      await put(
        `workspaces/${W}/packs/retpack/versions/${v}`,
        versionData(v, { status, publishedAt: serverTimestamp(), checksum: HEX, ...(status === "retired" ? { retiredAt: serverTimestamp() } : {}) }),
      );
      await put(`workspaces/${W}/packs/retpack/versions/${v}/chunks/concepts-0`, chunkData());
    }
    // A draft second version of the published pack.
    await put(`workspaces/${W}/packs/pubpack/versions/2`, versionData(2));
    await put(`workspaces/${W}/packs/pubpack/versions/2/chunks/concepts-0`, chunkData());

    await put(`workspaces/${W}/assignments/a1`, assignmentData({ packId: "asgpack", batchIds: ["b1"] }));
    await put(`workspaces/${W}/assignments/a2`, assignmentData({ packId: "pubpack", batchIds: ["b2"] }));
    await put(`workspaces/${W}/progress/lena_pubpack`, progressData("lena"));

    const inv = (code: string, over: Record<string, unknown>) => put(`workspaces/${W}/invites/${code}`, inviteData(over));
    await inv(INV_LEARNER, {});
    await inv(INV_TEACHER, { role: "teacher", maxUses: 1 });
    await inv(INV_ADMIN, { role: "admin", maxUses: 1 });
    await inv(INV_B1, { batchIds: ["b1"], createdBy: "tessa" });
    await inv(INV_EXPIRED, { expiresAt: past() });
    await inv(INV_FULL, { maxUses: 1, uses: 1 });
    await inv(INV_OFF, { disabled: true });

    await put(`shares/${SHARE}`, shareData({ createdBy: "tessa" }));

    await put(`users/lena`, profileData());
    await put(`users/lena/devices/d1`, deviceData());
    await put(`users/lena/events/session-0001`, eventsData());
    await put(`users/lena/state/${W}~pubpack`, stateData());
    await put(`users/lena/notes/n1`, noteData());
    await put(`users/lena/usage/20261120`, usageData());
  });
}

// ---------------------------------------------------------------- lifecycle and matrix runner

/** Add a member to a workspace with the rules switched off (for tests that need a second teacher and so on). */
export async function seedMember(wid: string, uid: string, role: string, batchIds: string[] = []): Promise<void> {
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore() as unknown as Firestore;
    await setDoc(doc(db, `workspaces/${wid}/members/${uid}`), { role, uid, batchIds, joinedAt: Timestamp.now() });
  });
}

/** Start the emulator environment and give every test a freshly seeded database. */
export function useRulesEnvironment(projectId: string, seeded = true): void {
  beforeAll(async () => {
    env = await initializeTestEnvironment({
      projectId,
      firestore: { rules: readFileSync(resolve(__dirname, "../../firestore.rules"), "utf8") },
    });
  });
  afterAll(() => env.cleanup());
  beforeEach(async () => {
    instances.clear();
    await env.clearFirestore();
    if (seeded) await seed();
  });
}

export type Op = (db: Firestore, uid: string) => Promise<unknown>;

/**
 * One test per actor: `allowed` actors must succeed, every other actor must be refused.
 * Each test starts from the same seeded database, so a successful write by one actor does not affect another.
 */
export function matrix(name: string, op: Op, allowed: Actor[]): void {
  for (const actor of ACTORS) {
    const expected = allowed.includes(actor);
    it(`${name} :: ${actor} ${expected ? "is allowed" : "is refused"}`, async () => {
      const result = op(dbFor(actor), UID[actor]);
      if (expected) await assertSucceeds(result);
      else await assertFails(result);
      expect(true).toBe(true);
    });
  }
}

export const STAFF: Actor[] = ["owner", "admin", "teacher"];
export const ADMINS: Actor[] = ["owner", "admin"];
export const MEMBERS: Actor[] = ["owner", "admin", "teacher", "learner", "learner2"];
export const SIGNED_IN: Actor[] = ["owner", "admin", "teacher", "learner", "learner2", "other"];

/** An audio lesson document of a pack (packs/{pid}/audio/{aid}). */
export const audioLessonData = (over: Record<string, unknown> = {}) => ({
  conceptId: "c1",
  packVersion: 1,
  mode: "narration",
  title: "Linear equations: a narrated lesson",
  lines: [{ speaker: "Teacher A", text: "Hello.", startMs: 0 }],
  durationMs: 60_000,
  codec: "opus-ogg",
  chunkCount: 2,
  bytes: 1000,
  checksum: HEX,
  createdBy: "tessa",
  createdAt: serverTimestamp(),
  ...over,
});
/** One chunk of an audio lesson. */
export const audioChunkData = (index = 0, size = 10, over: Record<string, unknown> = {}) => ({
  index,
  payload: Bytes.fromUint8Array(new Uint8Array(size)),
  bytes: size,
  checksum: HEX,
  createdAt: serverTimestamp(),
  ...over,
});
