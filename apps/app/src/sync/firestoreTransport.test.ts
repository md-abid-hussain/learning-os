import { beforeEach, describe, expect, it, vi } from "vitest";
import { Timestamp } from "firebase/firestore";
import { EVENT_SCHEMA_VERSION } from "@learning-os/schema";
import type { SessionBatch } from "@learning-os/learner-model";

const mocks = vi.hoisted(() => ({
  setDoc: vi.fn(),
  getDocFromServer: vi.fn(),
  getDocsFromServer: vi.fn(),
}));

vi.mock("firebase/firestore", async (importOriginal) => {
  const real = await importOriginal<typeof import("firebase/firestore")>();
  return {
    ...real,
    collection: () => ({}),
    doc: (...path: unknown[]) => ({ path }),
    query: () => ({}),
    orderBy: () => ({}),
    documentId: () => ({}),
    startAfter: () => ({}),
    limit: () => ({}),
    setDoc: mocks.setDoc,
    getDocFromServer: mocks.getDocFromServer,
    getDocsFromServer: mocks.getDocsFromServer,
  };
});

import { createFirestoreTransport, SyncError } from "./firestoreTransport";
import { needsAttention } from "./controller";

const db = {} as never;
const denied = Object.assign(new Error("denied"), { code: "permission-denied" });
const never = () => new Promise<void>(() => undefined);

function session(id = "s1"): SessionBatch {
  return {
    id,
    deviceId: "dev",
    startedAt: 1,
    endedAt: 2,
    events: [{ v: 1, id: "e1", ts: 1, deviceId: "dev", packId: "p", conceptId: "c", type: "explained", outcome: "none" }],
  } as SessionBatch;
}

const sessionDoc = (id: string, seconds: number, extra: Record<string, unknown> = {}) => ({
  id,
  get: (field: string) => (field === "createdAt" ? new Timestamp(seconds, 0) : undefined),
  data: () => ({
    schemaVersion: EVENT_SCHEMA_VERSION,
    deviceId: "dev",
    startedAt: 1,
    endedAt: 2,
    events: [{}],
    createdAt: new Timestamp(seconds, 0),
    ...extra,
  }),
});

beforeEach(() => {
  mocks.setDoc.mockReset();
  mocks.getDocFromServer.mockReset();
  mocks.getDocsFromServer.mockReset();
});

describe("uploads that never settle", () => {
  it("are waited for while recent, and issued again once stuck", async () => {
    let t = 0;
    mocks.setDoc.mockImplementation(never);
    const transport = createFirestoreTransport({ db, uid: "u", workspaceOf: () => null, timeoutMs: 1, now: () => t, stuckAfterMs: 1000 });
    await expect(transport.uploadSession(session())).rejects.toMatchObject({ code: "timeout" });
    await expect(transport.uploadSession(session())).rejects.toMatchObject({ code: "timeout" });
    expect(mocks.setDoc).toHaveBeenCalledTimes(1); // second try waited for the first
    t = 1001;
    await expect(transport.uploadSession(session())).rejects.toMatchObject({ code: "timeout" });
    expect(mocks.setDoc).toHaveBeenCalledTimes(2); // reissued
  });
});

describe("a refused session", () => {
  it("is tried a bounded number of times, then set aside quietly", async () => {
    mocks.setDoc.mockRejectedValue(denied);
    mocks.getDocFromServer.mockResolvedValue({ exists: () => false });
    const quarantined = vi.fn();
    const transport = createFirestoreTransport({ db, uid: "u", workspaceOf: () => null, maxConflicts: 3, onQuarantined: quarantined });
    for (let i = 0; i < 3; i++) await expect(transport.uploadSession(session())).rejects.toMatchObject({ code: "conflict" });
    expect(quarantined).toHaveBeenCalledTimes(1);
    await expect(transport.uploadSession(session())).rejects.toMatchObject({ code: "quarantined" });
    expect(mocks.setDoc).toHaveBeenCalledTimes(3);
    const error = new SyncError("quarantined", "x");
    const quiet = { failedSessions: [{ sessionId: "s1", error }], uploadedSessions: [], summaryFailures: [] };
    expect(needsAttention(quiet as never)).toBe(false);
  });
});

describe("summary for a pack missing from the workspace", () => {
  const summary = { v: 1, modelVersion: 1, packId: "p1", asOf: 1, mastery: {}, counts: { events: 0 }, lastActive: null } as never;
  const make = () => createFirestoreTransport({ db, uid: "u", workspaceOf: () => "w1" });

  it("is quiet, not attention, when the server confirms the pack has no document there", async () => {
    mocks.setDoc.mockRejectedValue(denied);
    mocks.getDocFromServer.mockResolvedValue({ exists: () => false });
    await expect(make().writeSummary(summary)).rejects.toMatchObject({ code: "no-workspace" });
  });

  it("stays a reported refusal when the pack exists, or the check itself fails", async () => {
    mocks.setDoc.mockRejectedValue(denied);
    mocks.getDocFromServer.mockResolvedValue({ exists: () => true });
    await expect(make().writeSummary(summary)).rejects.toBe(denied);
    mocks.getDocFromServer.mockRejectedValue(new Error("offline"));
    await expect(make().writeSummary(summary)).rejects.toBe(denied);
    mocks.getDocFromServer.mockRejectedValue(denied); // the rules refuse reads of documents that do not exist
    await expect(make().writeSummary(summary)).rejects.toMatchObject({ code: "no-workspace" });
  });
});

describe("downloads", () => {
  it("report an unreadable document and stop before it", async () => {
    mocks.getDocsFromServer.mockResolvedValue({
      docs: [sessionDoc("a", 1), sessionDoc("b", 2, { schemaVersion: 99 }), sessionDoc("c", 3)],
    });
    const skipped = vi.fn();
    const transport = createFirestoreTransport({ db, uid: "u", workspaceOf: () => null, onSkipped: skipped });
    const result = await transport.downloadSessions(null);
    expect(result.sessions.map((s) => s.id)).toEqual(["a"]);
    expect(result.cursor).toBe("1:0:a");
    expect(result.error).toMatchObject({ code: "invalid" });
    expect(skipped).toHaveBeenCalledWith(expect.objectContaining({ sessionId: "b" }));
  });

  it("fail outright when the first page fails", async () => {
    mocks.getDocsFromServer.mockRejectedValue(new Error("offline"));
    await expect(createFirestoreTransport({ db, uid: "u", workspaceOf: () => null }).downloadSessions(null)).rejects.toThrow("offline");
  });

  it("keep earlier pages when a later page fails", async () => {
    mocks.getDocsFromServer
      .mockResolvedValueOnce({ docs: [sessionDoc("a", 1), sessionDoc("b", 2)] })
      .mockRejectedValueOnce(new Error("offline"));
    const transport = createFirestoreTransport({ db, uid: "u", workspaceOf: () => null, pageSize: 2 });
    const result = await transport.downloadSessions(null);
    expect(result.sessions.map((s) => s.id)).toEqual(["a", "b"]);
    expect(result.cursor).toBe("2:0:b");
    expect(result.error).toBeDefined();
  });

  it("say so when the page cap is hit", async () => {
    mocks.getDocsFromServer.mockImplementation(async () => ({ docs: [sessionDoc("a", 1), sessionDoc("b", 2)] }));
    const transport = createFirestoreTransport({ db, uid: "u", workspaceOf: () => null, pageSize: 2, maxPages: 2 });
    expect((await transport.downloadSessions(null)).hasMore).toBe(true);
  });
});

describe("summary of a pack keyed by the person's Personal workspace", () => {
  const key = "p_u~unit-1"; // `packKeyFor`: study data is keyed by the Personal workspace whatever the pack is
  const summary = { v: 1, modelVersion: 1, packId: key, asOf: 1, mastery: {}, counts: { events: 0 }, lastActive: null } as never;

  it("finds the class that holds the pack by the pack's own id and writes the summary there", async () => {
    const asked: string[] = [];
    mocks.setDoc.mockResolvedValue(undefined);
    const transport = createFirestoreTransport({ db, uid: "u", workspaceOf: (k) => (asked.push(k), k === "unit-1" ? "class-1" : null) });
    await transport.writeSummary(summary);
    expect(asked).toEqual(["unit-1"]);
    expect(mocks.setDoc.mock.calls[0]![0]).toEqual({ path: [db, "workspaces", "class-1", "progress", "u_unit-1"] });
    expect(mocks.setDoc.mock.calls[0]![1]).toMatchObject({ packId: "unit-1", uid: "u" });
  });

  it("sends nothing for a pack that no class holds", async () => {
    const transport = createFirestoreTransport({ db, uid: "u", workspaceOf: () => null });
    await expect(transport.writeSummary(summary)).rejects.toMatchObject({ code: "no-workspace" });
    expect(mocks.setDoc).not.toHaveBeenCalled();
  });

  it("still refuses a key scoped to a different workspace than the one found", async () => {
    const transport = createFirestoreTransport({ db, uid: "u", workspaceOf: () => "class-1" });
    await expect(transport.writeSummary({ ...(summary as object), packId: "class-2~unit-1" } as never)).rejects.toMatchObject({ code: "invalid" });
  });
});

describe("a pack assigned by several classes", () => {
  const summary = { v: 1, modelVersion: 1, packId: "p_u~unit-1", asOf: 1, mastery: {}, counts: { events: 0 }, lastActive: null } as never;
  it("writes the summary to every class that holds it, and reports a failure after the others were tried", async () => {
    mocks.setDoc.mockResolvedValue(undefined);
    const t = createFirestoreTransport({ db, uid: "u", workspaceOf: () => "c2", alsoIn: () => ["c1", "c2"] });
    await t.writeSummary(summary);
    expect(mocks.setDoc.mock.calls.map((c) => (c[0] as { path: unknown[] }).path[2])).toEqual(["c2", "c1"]);
    mocks.setDoc.mockReset();
    mocks.setDoc.mockRejectedValueOnce(new Error("boom")).mockResolvedValue(undefined);
    await expect(t.writeSummary(summary)).rejects.toThrow("boom");
    expect(mocks.setDoc).toHaveBeenCalledTimes(2);
  });

describe("a class that keeps refusing the summary", () => {
  const summary = { v: 1, modelVersion: 1, packId: "p_u~unit-1", asOf: 1, mastery: {}, counts: { events: 0 }, lastActive: null } as never;
  const settle = () => new Promise((r) => setTimeout(r, 0));
  /** setDoc refused; the pack read is refused too (what a removed member gets); the membership read says what it says. */
  function removedMember(membership: "gone" | "present" | "unreadable") {
    mocks.setDoc.mockReset();
    mocks.setDoc.mockRejectedValue(denied);
    mocks.getDocFromServer.mockReset();
    mocks.getDocFromServer.mockImplementation(async (ref: { path: unknown[] }) => {
      if (ref.path[3] === "members") {
        if (membership === "unreadable") throw new Error("offline");
        return { exists: () => membership === "present" };
      }
      throw denied; // the pack document
    });
    const dropped: string[] = [];
    const t = createFirestoreTransport({ db, uid: "u", workspaceOf: () => "gone", onWorkspaceDenied: (w) => dropped.push(w) });
    return { t, dropped };
  }
  it("is dropped after three refusals in a row when the server says the person is no longer a member", async () => {
    const { t, dropped } = removedMember("gone");
    for (let i = 0; i < 3; i += 1) await expect(t.writeSummary(summary)).rejects.toBeDefined();
    await settle();
    expect(dropped).toEqual(["gone"]);
  });
  it("is kept when the membership still exists (a transient refusal), or cannot be checked", async () => {
    for (const membership of ["present", "unreadable"] as const) {
      const { t, dropped } = removedMember(membership);
      for (let i = 0; i < 4; i += 1) await expect(t.writeSummary(summary)).rejects.toBeDefined();
      await settle();
      expect(dropped).toEqual([]);
    }
  });
  it("starts the count again after a success", async () => {
    const { t, dropped } = removedMember("gone");
    for (let i = 0; i < 2; i += 1) await expect(t.writeSummary(summary)).rejects.toBeDefined();
    mocks.setDoc.mockResolvedValueOnce(undefined);
    await t.writeSummary(summary);
    mocks.setDoc.mockRejectedValue(denied);
    for (let i = 0; i < 2; i += 1) await expect(t.writeSummary(summary)).rejects.toBeDefined();
    await settle();
    expect(dropped).toEqual([]);
  });
  it("reports the first real fault, not a quiet one from another class", async () => {
    mocks.getDocFromServer.mockResolvedValue({ exists: () => false });
    const t = createFirestoreTransport({ db, uid: "u", workspaceOf: () => "c1", alsoIn: () => ["c1", "c2"] });
    mocks.setDoc.mockReset();
    mocks.setDoc.mockRejectedValueOnce(denied).mockRejectedValueOnce(new Error("boom"));
    // c1: refused and the pack is missing there (quiet: nothing to report to yet); c2: a real failure.
    await expect(t.writeSummary(summary)).rejects.toThrow("boom");
  });
});
});
