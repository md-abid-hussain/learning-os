import { describe, expect, it } from "vitest";
import {
  AssignmentDocSchema,
  BatchDocSchema,
  CHUNK_PAYLOAD_MAX_BYTES,
  ChunkDocSchema,
  DeviceSchema,
  EventBatchSchema,
  GroupWorkspaceIdSchema,
  InviteDocSchema,
  LearnerStateSchema,
  LIMITS,
  MemberDocSchema,
  NoteSchema,
  PackDocSchema,
  PackVersionDocSchema,
  ProgressDocSchema,
  RECORD_BODY_MAX,
  RecordDocSchema,
  recordKey,
  ShareDocSchema,
  SourceDocSchema,
  UsageSchema,
  UserProfileSchema,
  WorkspaceDocSchema,
  chunkTypeForKind,
  decodeChunkPayload,
  encodeChunkPayload,
  newToken,
  newWorkspaceId,
  buildChunkFields,
  progressDocId,
  sha256HexOf,
  stateDocId,
  usageDayId,
} from "./index";

const ts = { toMillis: () => 1 };
const server = { _methodName: "serverTimestamp" as const };
const hex = "a".repeat(64);
type Parser = { safeParse(value: unknown): { success: boolean } };
const ok = (schema: Parser, value: unknown) => expect(schema.safeParse(value).success).toBe(true);
const bad = (schema: Parser, value: unknown) => expect(schema.safeParse(value).success).toBe(false);

describe("timestamps", () => {
  it("accept a stored Timestamp and the server timestamp sentinel, and nothing else", () => {
    ok(UserProfileSchema, { createdAt: ts, updatedAt: server });
    bad(UserProfileSchema, { createdAt: 5, updatedAt: server });
    bad(UserProfileSchema, { createdAt: "2026-01-01", updatedAt: server });
    bad(UserProfileSchema, { createdAt: {}, updatedAt: server });
  });
});

describe("user documents", () => {
  it("profile: optional fields, size limits, no extra fields", () => {
    ok(UserProfileSchema, { displayName: "Asha", defaultWorkspaceId: "p_asha", settings: { theme: "dark" }, createdAt: ts, updatedAt: ts });
    bad(UserProfileSchema, { displayName: "x".repeat(81), createdAt: ts, updatedAt: ts });
    bad(UserProfileSchema, { email: "a@b.c", createdAt: ts, updatedAt: ts });
    bad(UserProfileSchema, {
      settings: Object.fromEntries(Array.from({ length: 31 }, (_, i) => [`k${i}`, i])),
      createdAt: ts,
      updatedAt: ts,
    });
  });

  it("device: capabilities are an allowlist", () => {
    ok(DeviceSchema, { capabilities: { localModel: "ready", contextTokens: 4096 }, lastSeen: server, createdAt: server });
    bad(DeviceSchema, { capabilities: { localModel: "maybe" }, lastSeen: ts, createdAt: ts });
    bad(DeviceSchema, { capabilities: { root: true }, lastSeen: ts, createdAt: ts });
  });

  const event = { v: 1, id: "e1", ts: 1, deviceId: "d1", packId: "p1", conceptId: "c1", type: "answered", outcome: "correct" };
  it("event batch: 1 to 300 events, count must match, times in order", () => {
    const batch = { schemaVersion: 1, deviceId: "d1", startedAt: 1, endedAt: 2, events: [event], eventCount: 1, createdAt: server };
    ok(EventBatchSchema, batch);
    ok(EventBatchSchema, { ...batch, events: [{ ...event, type: "card_reviewed", rating: 3 }] });
    bad(EventBatchSchema, { ...batch, events: [{ ...event, type: "card_reviewed", rating: 5 }] });
    bad(EventBatchSchema, { ...batch, events: [], eventCount: 0 });
    bad(EventBatchSchema, { ...batch, eventCount: 2 });
    bad(EventBatchSchema, { ...batch, startedAt: 5, endedAt: 2 });
    const { startedAt: _s, ...noStart } = batch;
    bad(EventBatchSchema, noStart);
    const many = Array.from({ length: LIMITS.eventsPerSession + 1 }, (_, i) => ({ ...event, id: `e${i}` }));
    bad(EventBatchSchema, { ...batch, events: many, eventCount: many.length });
    // A type from a newer app is kept (replay ignores it); only a malformed word is refused.
    ok(EventBatchSchema, { ...batch, events: [{ ...event, type: "cheated" }] });
    bad(EventBatchSchema, { ...batch, events: [{ ...event, type: "Cheated!" }] });
    bad(EventBatchSchema, { ...batch, events: [{ ...event, type: "" }] });
  });

  it("state, note and usage", () => {
    const key = { ts: 5, deviceId: "d1", id: "e1" };
    const snap = (packId: string) => ({
      format: 1,
      modelVersion: 1,
      packId,
      eventWatermark: key,
      eventCount: 1,
      state: { modelVersion: 1, packId, config: { tzOffsetMinutes: 0 }, concepts: {}, cards: {}, days: {}, eventCount: 1, eventWatermark: key, recentIds: ["e1"] },
    });
    const state = { packId: "algebra-1", workspaceId: "p_a", snapshot: snap("algebra-1"), schemaVersion: 1, updatedAt: server };
    ok(LearnerStateSchema, state);
    ok(LearnerStateSchema, { ...state, cursor: "12" });
    ok(LearnerStateSchema, { ...state, snapshot: { ...snap("algebra-1"), eventWatermark: null, state: { ...snap("algebra-1").state, eventWatermark: null } } });
    bad(LearnerStateSchema, { ...state, packId: "Algebra" });
    bad(LearnerStateSchema, { ...state, snapshot: snap("other") });
    bad(LearnerStateSchema, { ...state, snapshot: { ...snap("algebra-1"), format: 2 } });
    bad(LearnerStateSchema, { ...state, snapshot: { ...snap("algebra-1"), extra: 1 } });
    bad(LearnerStateSchema, { ...state, version: 1 });
    ok(NoteSchema, { kind: "note", body: "remember this", createdAt: server, updatedAt: server });
    bad(NoteSchema, { kind: "note", body: "x".repeat(LIMITS.noteBody + 1), createdAt: server, updatedAt: server });
    bad(NoteSchema, { kind: "shout", body: "", createdAt: server, updatedAt: server });
    const usage = { deviceCalls: 1, cloudCalls: 0, inTokensEst: 10, outTokensEst: 5, costEstMicros: 0, updatedAt: server };
    ok(UsageSchema, usage);
    bad(UsageSchema, { ...usage, deviceCalls: -1 });
  });
});

describe("workspace documents", () => {
  it("workspace: free plan only, policy optional and strict", () => {
    const ws = { name: "Class 8B", type: "group", ownerUid: "u1", plan: "free", createdAt: server };
    ok(WorkspaceDocSchema, ws);
    ok(WorkspaceDocSchema, { ...ws, policy: { allowLinkSharing: true, deviceOnly: false } });
    bad(WorkspaceDocSchema, { ...ws, plan: "org" });
    bad(WorkspaceDocSchema, { ...ws, type: "school" });
    bad(WorkspaceDocSchema, { ...ws, policy: { allowLinkSharing: true } });
    ok(WorkspaceDocSchema, { ...ws, closedAt: server });
    bad(WorkspaceDocSchema, { ...ws, closedAt: "yesterday" });
  });

  it("group workspace ids are random and never start with p_", () => {
    ok(GroupWorkspaceIdSchema, "AbCdEfGhIjKlMnOpQrSt");
    bad(GroupWorkspaceIdSchema, "p_" + "x".repeat(20));
    bad(GroupWorkspaceIdSchema, "short");
  });

  it("member: four roles, bounded batch list", () => {
    ok(MemberDocSchema, { role: "learner", batchIds: ["b1"], joinedAt: server, uid: "u1", inviteCode: newToken() });
    bad(MemberDocSchema, { role: "superuser", batchIds: [], joinedAt: server });
    bad(MemberDocSchema, { role: "learner", batchIds: Array.from({ length: 21 }, (_, i) => `b${i}`), joinedAt: server });
    bad(MemberDocSchema, { role: "learner", batchIds: [], joinedAt: server, inviteCode: "short" });
    bad(MemberDocSchema, { role: "learner", batchIds: [], joinedAt: server, isAdmin: true });
  });

  const invite = { role: "learner", batchIds: [], expiresAt: ts, maxUses: 5, uses: 0, disabled: false, createdBy: "u1", createdAt: server, workspaceName: "Class" };
  it("invite: never an owner role, uses cannot exceed maxUses", () => {
    ok(InviteDocSchema, invite);
    bad(InviteDocSchema, { ...invite, role: "owner" });
    bad(InviteDocSchema, { ...invite, uses: 6 });
    bad(InviteDocSchema, { ...invite, maxUses: 0 });
    bad(InviteDocSchema, { ...invite, maxUses: 1001 });
  });

  it("invite: admin and teacher invites are single-use", () => {
    ok(InviteDocSchema, { ...invite, role: "teacher", maxUses: 1 });
    ok(InviteDocSchema, { ...invite, role: "admin", maxUses: 1 });
    bad(InviteDocSchema, { ...invite, role: "teacher", maxUses: 2 });
    bad(InviteDocSchema, { ...invite, role: "admin", maxUses: 5 });
  });

  it("newToken is 128 bits of URL-safe base64", () => {
    const token = newToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(newToken()).not.toBe(token);
    expect(newToken(() => new Uint8Array(16))).toBe("AAAAAAAAAAAAAAAAAAAAAA");
  });

  it("batch, source, assignment, share", () => {
    ok(BatchDocSchema, { name: "8B", courseIds: [], createdBy: "u1", createdAt: server });
    bad(BatchDocSchema, { name: "", courseIds: [], createdBy: "u1", createdAt: server });
    const source = { title: "Chapter 1", kind: "pdf", outline: [{ h: "Intro" }], createdBy: "u1", createdAt: server, updatedAt: server };
    ok(SourceDocSchema, source);
    bad(SourceDocSchema, { ...source, kind: "exe" });
    const assignment = { packId: "algebra-1", version: 1, batchIds: ["b1"], createdBy: "u1", createdAt: server };
    ok(AssignmentDocSchema, assignment);
    bad(AssignmentDocSchema, { ...assignment, batchIds: [] });
    const share = { wid: "w".repeat(20), pid: "algebra-1", version: 2, createdBy: "u1", createdAt: server };
    ok(ShareDocSchema, share);
    bad(ShareDocSchema, { ...share, pid: "Algebra" });
  });

  const concept = { level: 2, score: 0.5, attempts: 3, correct: 2, partial: 0, incorrect: 1, hintsUsed: 0, lastSeen: 5 };
  const progress = {
    uid: "u1",
    v: 1,
    modelVersion: 1,
    packId: "algebra-1",
    asOf: 10,
    mastery: { c1: concept },
    counts: { events: 3, attempts: 3 },
    lastActive: 5,
    updatedAt: server,
  };
  it("progress summary has the learner model's ProgressSummary shape, and its id", () => {
    ok(ProgressDocSchema, progress);
    ok(ProgressDocSchema, { ...progress, lastActive: null, mastery: { c1: { ...concept, lastSeen: null } } });
    bad(ProgressDocSchema, { ...progress, notes: "private" });
    bad(ProgressDocSchema, { ...progress, lastActive: ts });
    bad(ProgressDocSchema, { ...progress, v: 2 });
    bad(ProgressDocSchema, { ...progress, mastery: { c1: { ...concept, level: 5 } } });
    bad(ProgressDocSchema, { ...progress, mastery: { c1: { ...concept, answer: "x" } } });
    bad(ProgressDocSchema, { ...progress, counts: Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`k${i}`, i])) });
    expect(progressDocId("u1", "algebra-1")).toBe("u1_algebra-1");
  });
});

describe("packs, versions and chunks", () => {
  const pack = { title: "Linear equations", subjectProfile: "school", level: "Class 8", language: "en", currentVersion: 0, visibility: "draft", assignedBatchIds: [], createdBy: "u1", createdAt: server, updatedAt: server };
  it("pack: sharing needs a published version", () => {
    ok(PackDocSchema, pack);
    ok(PackDocSchema, { ...pack, visibility: "published", currentVersion: 1 });
    ok(PackDocSchema, { ...pack, visibility: "archived", currentVersion: 1 });
    bad(PackDocSchema, { ...pack, visibility: "published", currentVersion: 0 });
    bad(PackDocSchema, { ...pack, visibility: "secret" });
    bad(PackDocSchema, { ...pack, title: "x".repeat(121) });
  });
  it("pack: the subject the learner typed is optional and bounded", () => {
    ok(PackDocSchema, { ...pack, subject: "Contract law" });
    bad(PackDocSchema, { ...pack, subject: "" });
    bad(PackDocSchema, { ...pack, subject: "x".repeat(81) });
  });

  const version = { version: 1, status: "draft", schemaVersion: 1, conceptCount: 2, questionCount: 4, chunkIds: ["concepts-0"], conceptIndex: [], createdBy: "u1", createdAt: server };
  it("version: draft has no publishedAt; published needs publishedAt and checksum", () => {
    ok(PackVersionDocSchema, version);
    ok(PackVersionDocSchema, { ...version, status: "published", publishedAt: server, checksum: hex });
    bad(PackVersionDocSchema, { ...version, publishedAt: server });
    bad(PackVersionDocSchema, { ...version, status: "published", checksum: hex });
    bad(PackVersionDocSchema, { ...version, status: "published", publishedAt: server });
    bad(PackVersionDocSchema, { ...version, checksum: "nothex" });
    const published = { ...version, status: "published", publishedAt: ts, checksum: hex };
    ok(PackVersionDocSchema, { ...published, status: "retired", retiredAt: server });
    bad(PackVersionDocSchema, { ...published, status: "retired" });
    bad(PackVersionDocSchema, { ...published, retiredAt: server });
    bad(PackVersionDocSchema, { ...version, retiredAt: server });
    bad(PackVersionDocSchema, { ...version, chunkIds: Array.from({ length: 501 }, (_, i) => `c${i}`) });
    bad(PackVersionDocSchema, { ...version, chunkIds: ["Bad Id"] });
  });

  it("chunk: payload is bytes of 1 byte to 900 KB and the byte count must match", () => {
    const payload = new Uint8Array(10);
    const chunk = { type: "concepts", index: 0, payload, bytes: 10, checksum: hex, createdAt: server };
    ok(ChunkDocSchema, chunk);
    ok(ChunkDocSchema, { ...chunk, payload: { toUint8Array: () => payload } });
    bad(ChunkDocSchema, { ...chunk, bytes: 11 });
    bad(ChunkDocSchema, { ...chunk, payload: new Uint8Array(0), bytes: 1 });
    bad(ChunkDocSchema, { ...chunk, payload: new Uint8Array(CHUNK_PAYLOAD_MAX_BYTES + 1), bytes: CHUNK_PAYLOAD_MAX_BYTES });
    ok(ChunkDocSchema, { ...chunk, payload: new Uint8Array(CHUNK_PAYLOAD_MAX_BYTES), bytes: CHUNK_PAYLOAD_MAX_BYTES });
    bad(ChunkDocSchema, { ...chunk, payload: "text" });
    bad(ChunkDocSchema, { ...chunk, type: "video" });
  });

  it("chunk payload helpers round-trip and the kind maps to the stored type", async () => {
    const items = [{ id: "c1", title: "Balance" }];
    const bytes = encodeChunkPayload(items);
    expect(decodeChunkPayload(bytes)).toEqual(items);
    expect(() => decodeChunkPayload(new TextEncoder().encode('{"a":1}'))).toThrow();
    expect(await sha256HexOf(new TextEncoder().encode("abc"))).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(chunkTypeForKind("workedExamples")).toBe("examples");
    expect(chunkTypeForKind("concepts")).toBe("concepts");
  });
});

describe("chunk and id helpers", () => {
  it("buildChunkFields computes the real payload size and checksum", async () => {
    const items = [{ a: 1 }];
    const fields = await buildChunkFields("concepts", 0, items);
    expect(fields.bytes).toBe(9); // {"a":1} wrapped in a list: [{"a":1}]
    expect(fields.payload.length).toBe(fields.bytes);
    expect(fields.checksum).toMatch(/^[a-f0-9]{64}$/);
    ok(ChunkDocSchema, { ...fields, createdAt: server });
  });

  it("newWorkspaceId never starts with p_ and is a valid group workspace id", () => {
    for (let i = 0; i < 200; i += 1) ok(GroupWorkspaceIdSchema, newWorkspaceId());
  });
});

describe("state document id", () => {
  it("combines workspace and pack so equal pack ids in two workspaces never collide", () => {
    expect(stateDocId("w1", "algebra-1")).toBe("w1~algebra-1");
    expect(stateDocId("w1", "algebra-1")).not.toBe(stateDocId("w2", "algebra-1"));
  });
});

describe("usage day id", () => {
  it("formats a UTC date as yyyymmdd", () => {
    expect(usageDayId(new Date(Date.UTC(2026, 10, 5)))).toBe("20261105");
  });
});

describe("synced records", () => {
  const rec = { kind: "course", ref: "c1", body: "{}", rev: 5, updatedAt: server };
  it("an envelope with a body, a clock and a server time", () => {
    ok(RecordDocSchema, rec);
    ok(RecordDocSchema, { ...rec, kind: "message", parent: "t1" });
    ok(RecordDocSchema, { ...rec, body: "", deleted: true });
  });
  it("a chunk or message must name its parent, and nothing else may", () => {
    bad(RecordDocSchema, { ...rec, kind: "chunk" });
    bad(RecordDocSchema, { ...rec, parent: "s1" });
  });
  it("bounds: body per kind, id characters, unknown kinds and fields, a deleted record is empty", () => {
    bad(RecordDocSchema, { ...rec, kind: "source", body: "x".repeat(RECORD_BODY_MAX.source + 1) });
    ok(RecordDocSchema, { ...rec, body: "x".repeat(RECORD_BODY_MAX.course) });
    bad(RecordDocSchema, { ...rec, ref: "a/b" });
    bad(RecordDocSchema, { ...rec, kind: "job" });
    bad(RecordDocSchema, { ...rec, extra: 1 });
    bad(RecordDocSchema, { ...rec, deleted: true });
    bad(RecordDocSchema, { ...rec, rev: -1 });
  });
  it("a personal note is a top-level record with its own body limit", () => {
    ok(RecordDocSchema, { ...rec, kind: "note", body: "x".repeat(RECORD_BODY_MAX.note) });
    bad(RecordDocSchema, { ...rec, kind: "note", body: "x".repeat(RECORD_BODY_MAX.note + 1) });
    bad(RecordDocSchema, { ...rec, kind: "note", parent: "c1" });
    expect(recordKey("note", "n1")).toBe("note~n1");
  });
  it("the document id names the kind and the parent", () => {
    expect(recordKey("course", "c1")).toBe("course~c1");
    expect(recordKey("chunk", "0", "s1")).toBe("chunk~s1~0");
    expect(recordKey("message", "m1", "t1")).toBe("message~t1~m1");
  });
});
