import { z } from "zod";
import { RoleSchema, WorkspaceTypeSchema } from "./roles";
import { CHUNK_MAX_BYTES, type ChunkKind } from "./pack";
import { EVENT_SCHEMA_VERSION, StudyEventSchema } from "./events";

/**
 * Zod schemas for every Firestore document in system-design section 3.1.
 *
 * These describe the document as it is written to, or read from, Firestore. They are kept in step
 * with `firestore.rules`: the rules enforce the same limits, so a document that passes its schema
 * here is accepted by the rules (given the right caller), and a document that fails here is
 * rejected by them. The rules cannot look inside lists and maps, so the element shapes (for example
 * the events in a session batch) are checked here only, and readers must validate what they read.
 *
 * Reading: a pending `serverTimestamp()` is `null` in `snapshot.data()` unless you pass
 * `{ serverTimestamps: "estimate" }`, which `TimestampValueSchema` accepts. Writing a Bytes field: wrap the
 * payload with `Bytes.fromUint8Array` (the SDK refuses a bare Uint8Array); build chunk fields with `buildChunkFields`.
 *
 * Documents are strict objects: unknown fields are rejected, like the rules do. The events inside a session
 * batch are validated with `StudyEventSchema`, which strips unknown keys instead.
 */

// ---------------------------------------------------------------- limits (mirrored in firestore.rules)

export const LIMITS = {
  name: 80,
  title: 120,
  sourceTitle: 200,
  profileField: 40,
  workspaceId: 140,
  userId: 128,
  batchIds: 20,
  courseIds: 50,
  assignedBatchIds: 50,
  assignmentBatchIds: 50,
  outline: 2000,
  conceptIndex: 2000,
  chunkIds: 500,
  eventsPerSession: 300,
  masteryEntries: 2000,
  cardEntries: 5000,
  noteBody: 20000,
  settingsEntries: 30,
  progressCounts: 20,
  inviteMaxUses: 1000,
  inviteMaxLifetimeDays: 90,
  version: 99999,
} as const;

/** Largest chunk payload in bytes. Same value as the pack module and the rules (900 KB). */
export const CHUNK_PAYLOAD_MAX_BYTES = CHUNK_MAX_BYTES;

// ---------------------------------------------------------------- primitives

/** What a Firestore `Timestamp` looks like to us (the SDK class has `toMillis()`). */
export interface TimestampLike {
  toMillis(): number;
}

/** What `serverTimestamp()` returns before the write is committed. */
export interface ServerTimestampSentinel {
  _methodName: "serverTimestamp";
}

/** A stored `Timestamp`, or the `serverTimestamp()` sentinel while writing. */
export const TimestampValueSchema = z.custom<TimestampLike | ServerTimestampSentinel>(
  (value) =>
    typeof value === "object" &&
    value !== null &&
    (typeof (value as TimestampLike).toMillis === "function" ||
      (value as ServerTimestampSentinel)._methodName === "serverTimestamp"),
  { message: "expected a Firestore Timestamp or serverTimestamp()" },
);
export type TimestampValue = z.infer<typeof TimestampValueSchema>;

/** Firestore `Bytes` (has `toUint8Array()`), or a plain `Uint8Array`. */
export interface BytesLike {
  toUint8Array(): Uint8Array;
}
export const BytesSchema = z.custom<Uint8Array | BytesLike>(
  (value) => value instanceof Uint8Array || (typeof value === "object" && value !== null && typeof (value as BytesLike).toUint8Array === "function"),
  { message: "expected bytes" },
);

function byteLengthOf(value: Uint8Array | BytesLike): number {
  return value instanceof Uint8Array ? value.length : value.toUint8Array().length;
}

const uid = () => z.string().min(1).max(LIMITS.userId);
const workspaceId = () => z.string().min(1).max(LIMITS.workspaceId);
/** Lowercase id used inside packs (same rule as the pack format). */
const packLocalId = () => z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/);
const tokenId = () => z.string().regex(/^[A-Za-z0-9_-]{22,64}$/, "random token of 22 to 64 URL-safe characters");
const sha256Hex = () => z.string().regex(/^[a-f0-9]{64}$/, "lowercase SHA-256 hex");
const batchIdList = (max: number) => z.array(z.string().min(1).max(64)).max(max);
const boundedInt = (min: number, max: number) => z.number().int().min(min).max(max);

// ---------------------------------------------------------------- id helpers

/** Random workspace id for group and organisation workspaces (16 to 64 URL-safe chars, never `p_`). */
export const GroupWorkspaceIdSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{16,64}$/)
  .refine((id) => !id.startsWith("p_"), "must not start with p_ (reserved for personal workspaces)");

/** Document id of a progress summary: `{uid}_{packId}`. */
export function progressDocId(userId: string, packId: string): string {
  return `${userId}_${packId}`;
}

/** Document id of a state snapshot, users/{uid}/state/{wid~packId}: pack ids are only unique inside one workspace. */
export function stateDocId(workspace: string, packId: string): string {
  return `${workspace}~${packId}`;
}

/**
 * Inverse of `stateDocId`. Null for a bare pack id (no workspace part), which is what study data used before pack ids were
 * scoped to a workspace (MD-343). Pack ids never contain "~", and neither do workspace ids.
 */
export function splitStateDocId(key: string): { workspaceId: string; packId: string } | null {
  const at = key.indexOf("~");
  if (at <= 0 || at === key.length - 1 || key.indexOf("~", at + 1) !== -1) return null;
  return { workspaceId: key.slice(0, at), packId: key.slice(at + 1) };
}

/** Day key used for `users/{uid}/usage/{yyyymmdd}`. */
export function usageDayId(date: Date): string {
  const y = date.getUTCFullYear().toString().padStart(4, "0");
  const m = (date.getUTCMonth() + 1).toString().padStart(2, "0");
  const d = date.getUTCDate().toString().padStart(2, "0");
  return `${y}${m}${d}`;
}

// ---------------------------------------------------------------- users/{uid}

export const UserProfileSchema = z.strictObject({
  displayName: z.string().min(1).max(LIMITS.name).optional(),
  defaultWorkspaceId: workspaceId().optional(),
  settings: z.record(z.string(), z.unknown()).refine((s) => Object.keys(s).length <= LIMITS.settingsEntries, "too many settings").optional(),
  createdAt: TimestampValueSchema,
  updatedAt: TimestampValueSchema,
});
export type UserProfile = z.infer<typeof UserProfileSchema>;

export const LOCAL_MODEL_STATES = ["none", "downloading", "ready", "unavailable"] as const;

/** users/{uid}/devices/{deviceId} */
export const DeviceSchema = z.strictObject({
  name: z.string().min(1).max(LIMITS.name).optional(),
  platform: z.string().min(1).max(LIMITS.profileField).optional(),
  capabilities: z.strictObject({
    localModel: z.enum(LOCAL_MODEL_STATES).optional(),
    modelName: z.string().min(1).max(LIMITS.name).optional(),
    contextTokens: boundedInt(0, 10_000_000).optional(),
    supportsImages: z.boolean().optional(),
    supportsAudio: z.boolean().optional(),
  }),
  lastSeen: TimestampValueSchema,
  createdAt: TimestampValueSchema,
});
export type Device = z.infer<typeof DeviceSchema>;

/**
 * users/{uid}/events/{sessionId}: one append-only batch, at most 300 events. The document id is the
 * learner model's session id (letters, digits, `_`, `.` and `-`, 5 to 200 characters). A document can be
 * created once: writing the same id again is refused, so a retried upload must first check that the
 * document exists and treat that as "already uploaded".
 */
export const EventBatchSchema = z
  .strictObject({
    schemaVersion: z.literal(EVENT_SCHEMA_VERSION),
    deviceId: z.string().min(1).max(64),
    /** Epoch milliseconds of the first and last event. */
    startedAt: z.number().int().nonnegative(),
    endedAt: z.number().int().nonnegative(),
    events: z.array(StudyEventSchema).min(1).max(LIMITS.eventsPerSession),
    eventCount: boundedInt(1, LIMITS.eventsPerSession),
    createdAt: TimestampValueSchema,
  })
  .refine((batch) => batch.eventCount === batch.events.length, { path: ["eventCount"], message: "eventCount must equal events.length" })
  .refine((batch) => batch.endedAt >= batch.startedAt, { path: ["endedAt"], message: "endedAt must not be before startedAt" });
export type EventBatch = z.infer<typeof EventBatchSchema>;

export const STATE_SCHEMA_VERSION = 1;

/** Order key of an event, as in the learner model: events after it are the ones still to replay. */
const EventKeySchema = z.strictObject({
  ts: z.number().int().nonnegative(),
  deviceId: z.string().min(1).max(64),
  id: z.string().min(1).max(64),
});

const boundedRecord = (max: number) =>
  z.record(z.string(), z.unknown()).refine((m) => Object.keys(m).length <= max, `at most ${max} entries`);

/** The learner model's `Snapshot` (format 1) of one pack's derived state, with bounds the rules enforce. */
export const SnapshotDocSchema = z.strictObject({
  format: z.literal(1),
  modelVersion: boundedInt(1, 1000),
  packId: packLocalId(),
  eventWatermark: EventKeySchema.nullable(),
  eventCount: boundedInt(0, 1_000_000_000),
  state: z.strictObject({
    modelVersion: boundedInt(1, 1000),
    packId: packLocalId(),
    config: boundedRecord(10),
    concepts: boundedRecord(LIMITS.masteryEntries),
    cards: boundedRecord(LIMITS.cardEntries),
    days: boundedRecord(4000),
    eventCount: boundedInt(0, 1_000_000_000),
    eventWatermark: EventKeySchema.nullable(),
    recentIds: z.array(z.string().min(1).max(64)).max(500),
  }),
});

/**
 * users/{uid}/state/{wid~packId} (see `stateDocId`): the cached snapshot a device loads and extends by
 * replaying only newer sessions (system design 3.2). Rebuildable from the events, last writer wins.
 * `cursor` is the download cursor the snapshot is up to date with, if the transport uses one.
 */
export const LearnerStateSchema = z
  .strictObject({
    packId: packLocalId(),
    workspaceId: workspaceId(),
    snapshot: SnapshotDocSchema,
    cursor: z.string().min(1).max(200).nullable().optional(),
    schemaVersion: z.literal(STATE_SCHEMA_VERSION),
    updatedAt: TimestampValueSchema,
  })
  .refine((doc) => doc.snapshot.packId === doc.packId && doc.snapshot.state.packId === doc.packId, {
    path: ["snapshot"],
    message: "the snapshot must be for the same pack",
  });
export type LearnerState = z.infer<typeof LearnerStateSchema>;

/** users/{uid}/notes/{noteId}: private to the author. */
export const NoteSchema = z.strictObject({
  kind: z.enum(["note", "highlight"]),
  body: z.string().max(LIMITS.noteBody),
  packId: packLocalId().optional(),
  conceptId: packLocalId().optional(),
  workspaceId: workspaceId().optional(),
  anchor: z.string().min(1).max(500).optional(),
  createdAt: TimestampValueSchema,
  updatedAt: TimestampValueSchema,
});
export type Note = z.infer<typeof NoteSchema>;

/** users/{uid}/usage/{yyyymmdd}: advisory counters for the cost meter. */
export const UsageSchema = z.strictObject({
  deviceCalls: boundedInt(0, 1_000_000_000),
  cloudCalls: boundedInt(0, 1_000_000_000),
  inTokensEst: boundedInt(0, 1_000_000_000),
  outTokensEst: boundedInt(0, 1_000_000_000),
  costEstMicros: boundedInt(0, 1_000_000_000),
  updatedAt: TimestampValueSchema,
});
export type Usage = z.infer<typeof UsageSchema>;

// ---------------------------------------------------------------- users/{uid}/records/{key}

export const RECORD_KINDS = ["course", "pack", "source", "chunk", "thread", "message", "note"] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];

/**
 * The rebuilt app's own work (courses, unit packs, sources and their passages, tutor threads and messages, personal notes and
 * highlights) is stored as
 * one envelope per record under `users/{uid}/records`, private to the person and never written for a guest. The record
 * itself is a JSON string in `body`: Firestore refuses nested arrays and `undefined`, and the rules cannot look inside, so
 * readers parse the body with the record's own schema and drop what does not validate. `body` limits are in characters
 * (the rules count the same); the largest is kept under a third of Firestore's 1 MiB document limit in bytes.
 */
export const RECORD_BODY_MAX: Record<RecordKind, number> = {
  course: 300_000,
  pack: 300_000,
  source: 20_000,
  chunk: 250_000,
  thread: 20_000,
  message: 250_000,
  note: 40_000,
};
/** Records that belong to a parent (a source's passage chunk, a thread's message) carry its id. */
export const RECORD_HAS_PARENT: Record<RecordKind, boolean> = { course: false, pack: false, source: false, chunk: true, thread: false, message: true, note: false };

const recordId = () => z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);

/** The document id of a record: `course~<id>`, `chunk~<sourceId>~<n>`, `message~<threadId>~<id>`. */
export function recordKey(kind: RecordKind, ref: string, parent?: string): string {
  return RECORD_HAS_PARENT[kind] ? `${kind}~${parent}~${ref}` : `${kind}~${ref}`;
}

export const RecordDocSchema = z
  .strictObject({
    kind: z.enum(RECORD_KINDS),
    ref: recordId(),
    parent: recordId().optional(),
    /** The record as JSON; empty when `deleted`. */
    body: z.string().max(300_000),
    /** Last-write-wins clock in epoch ms, chosen by the writing device; a write with a smaller one is refused. */
    rev: boundedInt(0, 9_999_999_999_999),
    /** A deleted record stays as a marker so other devices remove it too. */
    deleted: z.boolean().optional(),
    updatedAt: TimestampValueSchema,
  })
  .superRefine((doc, ctx) => {
    if (RECORD_HAS_PARENT[doc.kind] !== (doc.parent !== undefined)) ctx.addIssue({ code: "custom", path: ["parent"], message: "a chunk or message names its parent; nothing else does" });
    if (doc.body.length > RECORD_BODY_MAX[doc.kind]) ctx.addIssue({ code: "custom", path: ["body"], message: "body too long for this kind of record" });
    if (doc.deleted && doc.body !== "") ctx.addIssue({ code: "custom", path: ["body"], message: "a deleted record has no body" });
  });
export type RecordDoc = z.infer<typeof RecordDocSchema>;

// ---------------------------------------------------------------- workspaces/{wid}

/** Most cloud runs one learner may use in a day when an Owner or Admin sets a limit. Advisory: counted on the learner's device. */
export const MAX_CLOUD_CALLS_PER_DAY = 1000;
/** Who may create a copy link for a pack: every Teacher and above, or only Owners and Admins. */
export const LinkSharingBySchema = z.enum(["staff", "admins"]);
export type LinkSharingBy = z.infer<typeof LinkSharingBySchema>;

export const WorkspacePolicySchema = z.strictObject({
  allowLinkSharing: z.boolean(),
  deviceOnly: z.boolean(),
  /** Absent: no limit. Advisory, as the product says: each device counts its own learner's cloud runs. */
  cloudCallsPerLearnerPerDay: z.number().int().min(1).max(MAX_CLOUD_CALLS_PER_DAY).optional(),
  /** Absent: Teachers and above, as before this setting existed. Only matters while `allowLinkSharing` is on. */
  linkSharingBy: LinkSharingBySchema.optional(),
});
export type WorkspacePolicy = z.infer<typeof WorkspacePolicySchema>;

/** The default when a workspace has no `policy` field: everything restricted. */
export const DEFAULT_WORKSPACE_POLICY: WorkspacePolicy = { allowLinkSharing: false, deviceOnly: false };

export const WorkspaceDocSchema = z.strictObject({
  name: z.string().min(1).max(LIMITS.name),
  type: WorkspaceTypeSchema,
  ownerUid: uid(),
  plan: z.literal("free"),
  createdAt: TimestampValueSchema,
  policy: WorkspacePolicySchema.optional(),
  /** Set once, by the Owner, to "delete" a group or organisation workspace. The document itself is never deleted. */
  closedAt: TimestampValueSchema.optional(),
});
export type WorkspaceDoc = z.infer<typeof WorkspaceDocSchema>;

/** workspaces/{wid}/members/{uid} */
export const MemberDocSchema = z.strictObject({
  role: RoleSchema,
  batchIds: batchIdList(LIMITS.batchIds),
  joinedAt: TimestampValueSchema,
  /** Equal to the document id. Needed for the "my workspaces" collection-group query. */
  uid: uid().optional(),
  inviteCode: tokenId().optional(),
  displayName: z.string().min(1).max(LIMITS.name).optional(),
});
export type MemberDoc = z.infer<typeof MemberDocSchema>;

export const INVITE_ROLES = ["admin", "teacher", "learner"] as const;

/** workspaces/{wid}/invites/{code}: the 128-bit code is the document id. */
export const InviteDocSchema = z
  .strictObject({
    role: z.enum(INVITE_ROLES),
    batchIds: batchIdList(LIMITS.batchIds),
    expiresAt: TimestampValueSchema,
    maxUses: boundedInt(1, LIMITS.inviteMaxUses),
    uses: boundedInt(0, LIMITS.inviteMaxUses),
    disabled: z.boolean(),
    createdBy: uid(),
    createdAt: TimestampValueSchema,
    /** Copy of the workspace name, so the join screen can show it before the user is a member. */
    workspaceName: z.string().min(1).max(LIMITS.name),
  })
  .refine((invite) => invite.uses <= invite.maxUses, { path: ["uses"], message: "uses cannot exceed maxUses" })
  .refine((invite) => invite.role === "learner" || invite.maxUses === 1, {
    path: ["maxUses"],
    message: "admin and teacher invites are single-use",
  });
export type InviteDoc = z.infer<typeof InviteDocSchema>;

/** Random group or organisation workspace id: never starts with `p_` (reserved for personal workspaces). */
export function newWorkspaceId(): string {
  return `w${newToken()}`;
}

/** Random invite code or share token: 128 bits as 22 base64url characters. Not for workspace ids (use `newWorkspaceId`). */
export function newToken(random: (n: number) => Uint8Array = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n))): string {
  const bytes = random(16);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** workspaces/{wid}/batches/{bid} */
export const BatchDocSchema = z.strictObject({
  name: z.string().min(1).max(LIMITS.name),
  courseIds: z.array(z.string().min(1).max(64)).max(LIMITS.courseIds),
  createdBy: uid(),
  createdAt: TimestampValueSchema,
});
export type BatchDoc = z.infer<typeof BatchDocSchema>;

export const SOURCE_KINDS = ["pdf", "image", "audio", "text", "url"] as const;

/** workspaces/{wid}/sources/{sid}: metadata and extracted outline only; the file stays on the uploader's device. */
export const SourceDocSchema = z.strictObject({
  title: z.string().min(1).max(LIMITS.sourceTitle),
  kind: z.enum(SOURCE_KINDS),
  outline: z.array(z.unknown()).max(LIMITS.outline),
  pageCount: boundedInt(0, 5000).optional(),
  mimeType: z.string().min(1).max(100).optional(),
  sizeBytes: boundedInt(0, 2_000_000_000).optional(),
  createdBy: uid(),
  createdAt: TimestampValueSchema,
  updatedAt: TimestampValueSchema,
});
export type SourceDoc = z.infer<typeof SourceDocSchema>;

export const PACK_VISIBILITIES = ["draft", "assigned", "published", "archived"] as const;

/**
 * workspaces/{wid}/packs/{pid}
 * draft: staff only. assigned: learners in `assignedBatchIds`. published: every member.
 */
export const PackDocSchema = z
  .strictObject({
    title: z.string().min(1).max(LIMITS.title),
    subjectProfile: z.string().min(1).max(LIMITS.profileField),
    subject: z.string().min(1).max(LIMITS.name).optional(),
    level: z.string().min(1).max(LIMITS.profileField),
    language: z.string().min(2).max(16),
    currentVersion: boundedInt(0, LIMITS.version),
    visibility: z.enum(PACK_VISIBILITIES),
    assignedBatchIds: batchIdList(LIMITS.assignedBatchIds),
    createdBy: uid(),
    createdAt: TimestampValueSchema,
    updatedAt: TimestampValueSchema,
  })
  .refine((pack) => pack.visibility === "draft" || pack.currentVersion >= 1, {
    path: ["visibility"],
    message: "a pack needs a published version before it is shared with learners",
  });
export type PackDoc = z.infer<typeof PackDocSchema>;

export const VERSION_STATUSES = ["draft", "published", "retired"] as const;

/**
 * workspaces/{wid}/packs/{pid}/versions/{v}: the manifest. Once `published` it never changes; an
 * Owner or Admin can later mark it `retired` (so its chunks can be deleted). The document is never
 * deleted, so a version number is never reused for different content.
 */
export const PackVersionDocSchema = z
  .strictObject({
    version: boundedInt(1, LIMITS.version),
    status: z.enum(VERSION_STATUSES),
    schemaVersion: z.literal(1),
    conceptCount: boundedInt(0, 2000),
    questionCount: boundedInt(0, 20000),
    chunkIds: z.array(z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/)).max(LIMITS.chunkIds),
    conceptIndex: z.array(z.unknown()).max(LIMITS.conceptIndex),
    /** What this version was called when it was published, so an older version downloads with its own title, level and language. */
    title: z.string().min(1).max(LIMITS.title).optional(),
    level: z.string().min(1).max(LIMITS.profileField).optional(),
    language: z.string().min(2).max(16).optional(),
    checksum: sha256Hex().optional(),
    publishedAt: TimestampValueSchema.optional(),
    retiredAt: TimestampValueSchema.optional(),
    createdBy: uid(),
    createdAt: TimestampValueSchema,
  })
  .superRefine((v, ctx) => {
    if (v.status === "draft" && (v.publishedAt !== undefined || v.retiredAt !== undefined)) {
      ctx.addIssue({ code: "custom", path: ["status"], message: "a draft has no publishedAt or retiredAt" });
    }
    if (v.status !== "draft" && (v.publishedAt === undefined || v.checksum === undefined)) {
      ctx.addIssue({ code: "custom", path: ["status"], message: "a published or retired version needs publishedAt and a checksum" });
    }
    if (v.status === "published" && v.retiredAt !== undefined) {
      ctx.addIssue({ code: "custom", path: ["retiredAt"], message: "only a retired version has retiredAt" });
    }
    if (v.status === "retired" && v.retiredAt === undefined) {
      ctx.addIssue({ code: "custom", path: ["retiredAt"], message: "a retired version needs retiredAt" });
    }
  });
export type PackVersionDoc = z.infer<typeof PackVersionDocSchema>;

export const CHUNK_TYPES = ["concepts", "questions", "examples", "diagrams", "audio"] as const;
export type ChunkType = (typeof CHUNK_TYPES)[number];

/** The pack module calls worked examples `workedExamples`; the stored chunk type is `examples`. */
export function chunkTypeForKind(kind: ChunkKind): ChunkType {
  return kind === "workedExamples" ? "examples" : kind;
}

/**
 * workspaces/{wid}/packs/{pid}/versions/{v}/chunks/{c}
 * The payload is always Bytes (UTF-8 JSON for text chunks, Opus for audio), because only Bytes can
 * have its size bounded in the security rules: 1 byte to 900 KB.
 */
export const ChunkDocSchema = z
  .strictObject({
    type: z.enum(CHUNK_TYPES),
    index: boundedInt(0, 9999),
    payload: BytesSchema,
    bytes: z.number().int().min(1).max(CHUNK_PAYLOAD_MAX_BYTES),
    checksum: sha256Hex(),
    createdAt: TimestampValueSchema,
  })
  .superRefine((chunk, ctx) => {
    const size = byteLengthOf(chunk.payload);
    if (size < 1 || size > CHUNK_PAYLOAD_MAX_BYTES) {
      ctx.addIssue({ code: "custom", path: ["payload"], message: `payload must be 1 to ${CHUNK_PAYLOAD_MAX_BYTES} bytes` });
    }
    if (size !== chunk.bytes) {
      ctx.addIssue({ code: "custom", path: ["bytes"], message: "bytes must equal the payload size" });
    }
  });
export type ChunkDoc = z.infer<typeof ChunkDocSchema>;

/**
 * Fields of a chunk document for a list of items. `bytes` is the real payload size (the pack module's
 * `PackChunk.bytes` counts a comma per item, so it is one larger and must not be used here). Wrap
 * `payload` with `Bytes.fromUint8Array` before writing it to Firestore.
 */
export async function buildChunkFields(
  type: ChunkType,
  index: number,
  items: unknown[],
): Promise<{ type: ChunkType; index: number; payload: Uint8Array; bytes: number; checksum: string }> {
  const payload = encodeChunkPayload(items);
  return { type, index, payload, bytes: payload.length, checksum: await sha256HexOf(payload) };
}

/** Encode the items of a text chunk as UTF-8 JSON bytes. */
export function encodeChunkPayload(items: unknown[]): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(items));
}

/** Decode a text chunk's payload. The result is untrusted: validate it against the pack schema. */
export function decodeChunkPayload(payload: Uint8Array): unknown[] {
  const parsed: unknown = JSON.parse(new TextDecoder().decode(payload));
  if (!Array.isArray(parsed)) throw new Error("chunk payload is not a list");
  return parsed;
}

/** SHA-256 of some bytes as lowercase hex (for chunk and version checksums). */
export async function sha256HexOf(bytes: Uint8Array): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// ---------------------------------------------------------------- audio lessons

export const AUDIO_MODES = ["narration", "discussion"] as const;
export type AudioMode = (typeof AUDIO_MODES)[number];

/** Most chunks one audio lesson can have (about 40 minutes of speech at the Opus bit rate the app uses). */
export const AUDIO_MAX_CHUNKS = 8;
/** Longest audio lesson, in milliseconds. */
export const AUDIO_MAX_DURATION_MS = 30 * 60_000;
/** Most transcript lines one audio lesson can have. */
export const AUDIO_MAX_LINES = 400;

/** One line of an audio lesson's transcript: who says it, what, and where in the audio it starts (an estimate within a stretch of script). */
export const AudioLineSchema = z.strictObject({
  speaker: z.string().min(1).max(40),
  text: z.string().min(1).max(1500),
  startMs: boundedInt(0, AUDIO_MAX_DURATION_MS),
});
export type AudioLine = z.infer<typeof AudioLineSchema>;

/**
 * workspaces/{wid}/packs/{pid}/audio/{aid}: one narrated lesson or two-teacher discussion about one concept of a pack. It is
 * made once, by staff, and shared: nothing about it is per learner. The audio itself is in `chunks/{c}` (Opus in an Ogg file,
 * cut into pieces under the document limit). It lives beside the versions, not inside one, because a published version never
 * changes and audio is made after a pack is published. Never edited: a new take is a new document.
 */
export const AudioLessonDocSchema = z
  .strictObject({
    conceptId: packLocalId(),
    /** The pack version whose text the script was written from. */
    packVersion: boundedInt(1, LIMITS.version),
    mode: z.enum(AUDIO_MODES),
    title: z.string().min(1).max(LIMITS.title),
    lines: z.array(AudioLineSchema).min(1).max(AUDIO_MAX_LINES),
    durationMs: boundedInt(1, AUDIO_MAX_DURATION_MS),
    codec: z.literal("opus-ogg"),
    chunkCount: boundedInt(1, AUDIO_MAX_CHUNKS),
    /** Size of the whole audio file, all chunks together. */
    bytes: boundedInt(1, AUDIO_MAX_CHUNKS * CHUNK_PAYLOAD_MAX_BYTES),
    /** SHA-256 of the whole audio file. */
    checksum: sha256Hex(),
    /** The speech model that spoke it. */
    model: z.string().min(1).max(64).optional(),
    createdBy: uid(),
    createdAt: TimestampValueSchema,
  })
  .superRefine((lesson, ctx) => {
    if (lesson.bytes > lesson.chunkCount * CHUNK_PAYLOAD_MAX_BYTES) {
      ctx.addIssue({ code: "custom", path: ["bytes"], message: "more bytes than the chunks can hold" });
    }
  });
export type AudioLessonDoc = z.infer<typeof AudioLessonDocSchema>;

/** workspaces/{wid}/packs/{pid}/audio/{aid}/chunks/{c}: one piece of the audio file, 1 byte to 900 KB. */
export const AudioChunkDocSchema = z
  .strictObject({
    index: boundedInt(0, AUDIO_MAX_CHUNKS - 1),
    payload: BytesSchema,
    bytes: z.number().int().min(1).max(CHUNK_PAYLOAD_MAX_BYTES),
    checksum: sha256Hex(),
    createdAt: TimestampValueSchema,
  })
  .superRefine((chunk, ctx) => {
    const size = byteLengthOf(chunk.payload);
    if (size < 1 || size > CHUNK_PAYLOAD_MAX_BYTES) {
      ctx.addIssue({ code: "custom", path: ["payload"], message: `payload must be 1 to ${CHUNK_PAYLOAD_MAX_BYTES} bytes` });
    }
    if (size !== chunk.bytes) {
      ctx.addIssue({ code: "custom", path: ["bytes"], message: "bytes must equal the payload size" });
    }
  });
export type AudioChunkDoc = z.infer<typeof AudioChunkDocSchema>;

/** workspaces/{wid}/assignments/{aid}: assigns one published version of a pack to batches. */
export const AssignmentDocSchema = z.strictObject({
  packId: packLocalId(),
  version: boundedInt(1, LIMITS.version),
  batchIds: z.array(z.string().min(1).max(64)).min(1).max(LIMITS.assignmentBatchIds),
  dueAt: TimestampValueSchema.optional(),
  createdBy: uid(),
  createdAt: TimestampValueSchema,
});
export type AssignmentDoc = z.infer<typeof AssignmentDocSchema>;

/** One concept in a progress summary (same shape as `ConceptSummary` in `@learning-os/learner-model`). */
export const ConceptSummarySchema = z.strictObject({
  level: z.number().int().min(0).max(4),
  score: z.number().min(0).max(1),
  attempts: z.number().int().nonnegative(),
  correct: z.number().int().nonnegative(),
  partial: z.number().int().nonnegative(),
  incorrect: z.number().int().nonnegative(),
  hintsUsed: z.number().int().nonnegative(),
  lastSeen: z.number().int().nonnegative().nullable(),
});

/**
 * workspaces/{wid}/progress/{uid_pid}: the teacher-visible summary written by the learner.
 * It is the learner model's `ProgressSummary` (v, modelVersion, packId, asOf, mastery, counts,
 * lastActive; times in epoch milliseconds) plus the owner's `uid` and the server write time.
 * Write it as `{ ...summarise(state, now), uid, updatedAt: serverTimestamp() }`.
 */
export const ProgressDocSchema = z.strictObject({
  uid: uid(),
  v: z.literal(1),
  modelVersion: boundedInt(1, 1000),
  packId: packLocalId(),
  asOf: z.number().int().nonnegative(),
  mastery: z.record(z.string(), ConceptSummarySchema).refine((m) => Object.keys(m).length <= LIMITS.masteryEntries, "too many concepts"),
  counts: z.record(z.string(), z.number().int().nonnegative()).refine((m) => Object.keys(m).length <= LIMITS.progressCounts, "too many counters"),
  lastActive: z.number().int().nonnegative().nullable(),
  updatedAt: TimestampValueSchema,
});
export type ProgressDoc = z.infer<typeof ProgressDocSchema>;

/** shares/{token}: copy-by-link pointer to one published version. */
export const ShareDocSchema = z.strictObject({
  wid: workspaceId(),
  pid: packLocalId(),
  version: boundedInt(1, LIMITS.version),
  createdBy: uid(),
  createdAt: TimestampValueSchema,
});
export type ShareDoc = z.infer<typeof ShareDocSchema>;

// ---------------------------------------------------------------- tests

/** Most questions one test can hold, and the most written answers a submission can carry. */
export const TEST_LIMITS = { questions: 200, answerChars: 8000, feedbackChars: 1000, durationMinutes: 600 } as const;

/**
 * workspaces/{wid}/tests/{tid}: a timed test drawn from one published version of a pack. The questions (with their answer
 * keys and rubrics) are the pack's own, which learners in the audience already download, so the test works offline and needs
 * no AI to build. `showResults` releases results to learners only after the window has closed and the teacher has confirmed
 * every written mark.
 */
export const TestDocSchema = z.strictObject({
  title: z.string().min(1).max(LIMITS.title),
  packId: packLocalId(),
  version: boundedInt(1, LIMITS.version),
  batchIds: z.array(z.string().min(1).max(64)).min(1).max(LIMITS.assignmentBatchIds),
  questionIds: z.array(packLocalId()).min(1).max(TEST_LIMITS.questions),
  opensAt: TimestampValueSchema,
  closesAt: TimestampValueSchema,
  durationMinutes: boundedInt(1, TEST_LIMITS.durationMinutes),
  showResults: z.boolean(),
  createdBy: uid(),
  createdAt: TimestampValueSchema,
});
export type TestDoc = z.infer<typeof TestDocSchema>;

/**
 * workspaces/{wid}/tests/{tid}/submissions/{uid}: one learner's test. The learner creates it once (answers, flags, the
 * provisional marks the device gave to written answers, with their grading traces) and can never change it. A teacher later
 * adds `review` (the confirmed mark and feedback for each written answer) and `reviewedAt`, and nothing else.
 * Multiple-choice and numeric answers are marked again from `answers` wherever the score is shown, so a stored mark is never
 * trusted for them.
 */
export const TestSubmissionDocSchema = z.strictObject({
  uid: uid(),
  answers: z.record(z.string(), z.string().max(TEST_LIMITS.answerChars)).refine((m) => Object.keys(m).length <= TEST_LIMITS.questions, "too many answers"),
  deviceGrades: z.record(z.string(), z.unknown()).refine((m) => Object.keys(m).length <= TEST_LIMITS.questions, "too many grades").optional(),
  flags: z.array(packLocalId()).max(TEST_LIMITS.questions).optional(),
  /** Epoch milliseconds on the learner's device: when the test was started, and when it was submitted. */
  startedAt: z.number().int().nonnegative(),
  deviceSubmittedAt: z.number().int().nonnegative(),
  review: z.record(z.string(), z.unknown()).refine((m) => Object.keys(m).length <= TEST_LIMITS.questions, "too many marks").optional(),
  reviewedAt: TimestampValueSchema.optional(),
  submittedAt: TimestampValueSchema,
});
export type TestSubmissionDoc = z.infer<typeof TestSubmissionDocSchema>;

// ---------------------------------------------------------------- documents in section 3.1 with no security rules yet

/** workspaces/{wid}/usageByUser/{uid_yyyymm}: monthly cost meter. The learner writes their own; they and Owner/Admin read. */
export const UsageByUserDocSchema = z.strictObject({
  uid: uid(),
  month: z.string().regex(/^[0-9]{6}$/),
  deviceCalls: boundedInt(0, 1_000_000_000),
  cloudCalls: boundedInt(0, 1_000_000_000),
  costEstMicros: boundedInt(0, 1_000_000_000),
  updatedAt: TimestampValueSchema,
});
export type UsageByUserDoc = z.infer<typeof UsageByUserDocSchema>;

// ---------------------------------------------------------------- shared topic catalog (ADR-011)

/**
 * The shared catalog: one built topic (a concept's explanations, questions, worked examples, key points and diagram) per document, written once
 * by whoever built it first and read by every signed-in person, guests included. Mirrored in `firestore.rules`.
 *
 * - `catalog/{key}`: the topic. The key is `subjectKey~titleKey~level~language`, so the same topic of the same subject, level
 *   and language is the same document for everyone. Never updated and never deleted by a client.
 * - `catalogIndex/{subjectKey}`: every key of a subject with its title, so one read tells the topic picker what is ready.
 * - `catalogQuota/{uid}`: how many topics this person published today; the rules cap it at `CATALOG_LIMITS.perDay`.
 * - `catalog/{key}/reports/{uid}`: one report per person per topic.
 *
 * Privacy (claim `privacy-stance`): only topics written from a course outline, a study brief or the web are published, never
 * a topic built from the learner's own files or library sources. `origin` records which, and the rules accept only those.
 */
export const CATALOG_LIMITS = {
  subject: 80,
  subjectKey: 60,
  title: 200,
  titleKey: 100,
  model: 64,
  /** The topic's JSON, in characters. Expected 10 to 40 KB; well under Firestore's 1 MiB document limit. */
  body: 200_000,
  /** Topics one person may publish in a (UTC) day. */
  perDay: 200,
  /** Keys in one subject's index document (each entry is a key and a title of at most 200 characters). */
  indexEntries: 2500,
  reportNote: 500,
} as const;

export const CATALOG_SCHEMA_VERSION = 1;
export const CATALOG_LEVELS = ["beginner", "intermediate", "advanced"] as const;
export type CatalogLevel = (typeof CATALOG_LEVELS)[number];
/** Where a published topic's content came from. A topic built from the learner's own files or library is never published. */
export const CATALOG_ORIGINS = ["outline", "brief", "web"] as const;
export type CatalogOrigin = (typeof CATALOG_ORIGINS)[number];
export const CATALOG_REPORT_REASONS = ["wrong", "unsafe", "spam", "other"] as const;
export type CatalogReportReason = (typeof CATALOG_REPORT_REASONS)[number];

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** A short stable hash, for a title with no Latin letters or digits to make a readable slug from. */
function slugHash(s: string): string {
  let h = 5381;
  for (const ch of s) h = ((h << 5) + h + ch.codePointAt(0)!) >>> 0;
  return `h${h.toString(36)}`;
}

/**
 * The normalised form of a subject or a topic title: case, accents, punctuation and spacing do not matter, so
 * "Black-box Testing" and "black box testing" are the same topic. "+" and "#" are words ("C++" is "c-plus-plus", "C#" is
 * "c-sharp"). Letters or digits outside a-z and 0-9 (Hindi, Chinese, "ß") are never dropped silently: the slug then ends with
 * a hash of the whole title, so "Class 10 गणित" and "Class 10 विज्ञान" are different topics.
 */
export function catalogSlug(text: string, max: number = CATALOG_LIMITS.titleKey): string {
  const folded = text.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
  const stripped = folded
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/&/g, " and ")
    .replace(/\+/g, " plus ")
    .replace(/#/g, " sharp ");
  const latin = stripped.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const lost = /[\p{L}\p{N}]/u.test(stripped.replace(/[a-z0-9]/g, ""));
  if (!lost) return latin.slice(0, max).replace(/-+$/, "") || slugHash(folded);
  const hash = slugHash(folded);
  const head = latin.slice(0, Math.max(0, max - hash.length - 1)).replace(/-+$/, "");
  return head ? `${head}-${hash}` : hash;
}

export interface CatalogKeyParts {
  subject: string;
  title: string;
  level: CatalogLevel;
  /** A BCP-47 base code ("en", "hi"). */
  language: string;
}

/** The document id of a topic: the subject plus the normalised title, level and language. */
export function catalogKey(parts: CatalogKeyParts): string {
  return `${catalogSlug(parts.subject, CATALOG_LIMITS.subjectKey)}~${catalogSlug(parts.title, CATALOG_LIMITS.titleKey)}~${parts.level}~${parts.language}`;
}

/** The day a quota count belongs to (UTC, as the rules compute it): 20261127. */
export function catalogQuotaDay(date: Date): number {
  return date.getUTCFullYear() * 10000 + (date.getUTCMonth() + 1) * 100 + date.getUTCDate();
}

const catalogSlugField = (max: number) => z.string().min(1).max(max).regex(SLUG, "normalised slug");
const catalogKeyField = () => z.string().min(1).max(400);

/** catalog/{key}: one built topic. Created once; never updated or deleted by a client. */
export const CatalogEntryDocSchema = z.strictObject({
  schemaVersion: z.literal(CATALOG_SCHEMA_VERSION),
  subject: z.string().min(1).max(CATALOG_LIMITS.subject),
  subjectKey: catalogSlugField(CATALOG_LIMITS.subjectKey),
  title: z.string().min(1).max(CATALOG_LIMITS.title),
  titleKey: catalogSlugField(CATALOG_LIMITS.titleKey),
  level: z.enum(CATALOG_LEVELS),
  language: z.string().regex(/^[a-z]{2,3}$/),
  origin: z.enum(CATALOG_ORIGINS),
  model: z.string().min(1).max(CATALOG_LIMITS.model),
  /** The topic as JSON: its title, summary and the Pack Builder's section (apps/app/src/catalog/body.ts). Firestore refuses nested arrays, and the rules can bound a string's size. Readers validate it. */
  body: z.string().min(2).max(CATALOG_LIMITS.body),
  builtBy: uid(),
  createdAt: TimestampValueSchema,
});
export type CatalogEntryDoc = z.infer<typeof CatalogEntryDocSchema>;

/** The key a topic document must have, from its own fields (the rules check the same). */
export const catalogDocKey = (d: Pick<CatalogEntryDoc, "subjectKey" | "titleKey" | "level" | "language">): string => `${d.subjectKey}~${d.titleKey}~${d.level}~${d.language}`;

/** catalogIndex/{subjectKey}: every topic key of a subject with its title. Each write adds exactly one key (`lastKey`). */
export const CatalogIndexDocSchema = z.strictObject({
  subject: z.string().min(1).max(CATALOG_LIMITS.subject),
  entries: z.record(catalogKeyField(), z.string().min(1).max(CATALOG_LIMITS.title)).refine((e) => Object.keys(e).length <= CATALOG_LIMITS.indexEntries, "too many entries"),
  lastKey: catalogKeyField(),
  updatedAt: TimestampValueSchema,
});
export type CatalogIndexDoc = z.infer<typeof CatalogIndexDocSchema>;

/** catalogQuota/{uid}: topics published today. Each write goes with exactly one new topic (`lastKey`). */
export const CatalogQuotaDocSchema = z.strictObject({
  day: boundedInt(20000101, 99991231),
  count: boundedInt(1, CATALOG_LIMITS.perDay),
  lastKey: catalogKeyField(),
  updatedAt: TimestampValueSchema,
});
export type CatalogQuotaDoc = z.infer<typeof CatalogQuotaDocSchema>;

/** catalog/{key}/reports/{uid}: one person's report of a topic. Written once. */
export const CatalogReportDocSchema = z.strictObject({
  reason: z.enum(CATALOG_REPORT_REASONS),
  note: z.string().min(1).max(CATALOG_LIMITS.reportNote).optional(),
  createdAt: TimestampValueSchema,
});
export type CatalogReportDoc = z.infer<typeof CatalogReportDocSchema>;

// ---------------------------------------------------------------- catalog courses (ADR-011)

/**
 * `catalogCourses/{key}`: a course outline others can start from (units and their topic titles, no content). The key is the
 * course title's slug (the subject its topics are published under), the level and the language, so the same course is one
 * document. Created once, never changed. Search uses `words` (the title's slugs). `catalogCourseQuota/{uid}` caps how many a
 * person publishes a day. Only outlines from the web (a goal researched online, or a public page) are published; a syllabus
 * the learner pasted or uploaded is not.
 */
export const CATALOG_COURSE_LIMITS = {
  title: 120,
  kind: 40,
  units: 60,
  topics: 2400,
  topicsPerUnit: 40,
  words: 24,
  word: 40,
  /** The outline's JSON, in characters. */
  body: 100_000,
  perDay: 20,
} as const;

/** The document id of a catalog course. */
export function catalogCourseKey(parts: { title: string; level: CatalogLevel; language: string }): string {
  return `${catalogSlug(parts.title, CATALOG_LIMITS.subjectKey)}~${parts.level}~${parts.language}`;
}

/** The searchable words of a title: its slug's parts of two letters or more, without repeats. */
export function catalogCourseWords(title: string): string[] {
  return [...new Set(catalogSlug(title, 200).split("-").filter((w) => w.length >= 2 && w.length <= CATALOG_COURSE_LIMITS.word))].slice(0, CATALOG_COURSE_LIMITS.words);
}

/** What a catalog course's `body` holds: its units in order, each with its topic titles. */
export const CatalogCourseBodySchema = z.object({
  units: z
    .array(z.object({ title: z.string().trim().min(1).max(120), topics: z.array(z.string().trim().min(1).max(120)).max(CATALOG_COURSE_LIMITS.topicsPerUnit) }))
    .min(1)
    .max(CATALOG_COURSE_LIMITS.units),
});
export type CatalogCourseBody = z.infer<typeof CatalogCourseBodySchema>;

export const CatalogCourseDocSchema = z.strictObject({
  schemaVersion: z.literal(1),
  title: z.string().min(1).max(CATALOG_COURSE_LIMITS.title),
  subjectKey: catalogSlugField(CATALOG_LIMITS.subjectKey),
  level: z.enum(CATALOG_LEVELS),
  language: z.string().regex(/^[a-z]{2,3}$/),
  kind: z.string().min(1).max(CATALOG_COURSE_LIMITS.kind).optional(),
  origin: z.enum(CATALOG_ORIGINS),
  unitCount: boundedInt(1, CATALOG_COURSE_LIMITS.units),
  topicCount: boundedInt(0, CATALOG_COURSE_LIMITS.topics),
  words: z.array(z.string().regex(/^[a-z0-9]{2,40}$/)).max(CATALOG_COURSE_LIMITS.words),
  body: z.string().min(2).max(CATALOG_COURSE_LIMITS.body),
  builtBy: uid(),
  createdAt: TimestampValueSchema,
});
export type CatalogCourseDoc = z.infer<typeof CatalogCourseDocSchema>;

/** catalogCourseQuota/{uid}: courses published today; each write goes with exactly one new course (`lastKey`). */
export const CatalogCourseQuotaDocSchema = z.strictObject({
  day: boundedInt(20000101, 99991231),
  count: boundedInt(1, CATALOG_COURSE_LIMITS.perDay),
  lastKey: catalogKeyField(),
  updatedAt: TimestampValueSchema,
});
