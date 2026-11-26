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
  /** What the server says: the pack read (a value or an error) and the person's own membership document. */
  function server(pack: "absent" | "present" | "refused" | "offline", member: "member" | "not-member" | "unreadable") {
    mocks.setDoc.mockRejectedValue(denied);
    mocks.getDocFromServer.mockReset();
    mocks.getDocFromServer.mockImplementation(async (ref: { path: unknown[] }) => {
      if (ref.path[3] === "members") {
        if (member === "unreadable") throw new Error("offline");
        return { exists: () => member === "member" };
      }
      if (pack === "refused") throw denied;
      if (pack === "offline") throw new Error("offline");
      return { exists: () => pack === "present" };
    });
  }

  it("is quiet, not attention, only for a member of the workspace when the pack is not there (absent, or the read refused as the rules do)", async () => {
    for (const pack of ["absent", "refused"] as const) {
      server(pack, "member");
      await expect(make().writeSummary(summary)).rejects.toMatchObject({ code: "no-workspace" });
    }
  });

  it("is a reported refusal when the person is not a member, or membership cannot be read (an App Check or sign-in failure looks the same)", async () => {
    for (const member of ["not-member", "unreadable"] as const) {
      server("refused", member);
      await expect(make().writeSummary(summary)).rejects.toBe(denied);
    }
  });

  it("is a reported refusal when the pack exists, or the pack check itself fails", async () => {
    for (const pack of ["present", "offline"] as const) {
      server(pack, "member");
      await expect(make().writeSummary(summary)).rejects.toBe(denied);
    }
  });
});

describe("downloads", () => {
  it("set an unreadable document aside, tell once, and keep downloading the sessions after it", async () => {
    mocks.getDocsFromServer.mockResolvedValue({
      docs: [sessionDoc("a", 1), sessionDoc("b", 2, { schemaVersion: 99 }), sessionDoc("c", 3)],
    });
    const skipped = vi.fn();
    const told = vi.fn();
    const transport = createFirestoreTransport({ db, uid: "u", workspaceOf: () => null, onSkipped: skipped, onUnreadable: told });
    const result = await transport.downloadSessions(null);
    expect(result.sessions.map((s) => s.id)).toEqual(["a", "c"]);
    expect(result.cursor).toBe("3:0:c");
    expect(result.error).toBeUndefined();
    expect(skipped).toHaveBeenCalledWith(expect.objectContaining({ sessionId: "b" }));
    expect(told).toHaveBeenCalledTimes(1);
    await transport.downloadSessions(null);
    expect(told).toHaveBeenCalledTimes(1); // once per document
  });

  it("read a set-aside document again by id after the wait, take it once readable, and keep waiting while it is not", async () => {
    const saved: Record<string, { at: number; reason: string }>[] = [];
    let clock = 1_000;
    const store = { load: () => ({}) as Record<string, { at: number; reason: string }>, save: (v: Record<string, { at: number; reason: string }>) => void saved.push(structuredClone(v)) };
    mocks.getDocsFromServer.mockResolvedValueOnce({ docs: [sessionDoc("a", 1), sessionDoc("b", 2, { schemaVersion: 99 })] });
    const transport = createFirestoreTransport({ db, uid: "u", workspaceOf: () => null, unreadableStore: store, quarantineRetryMs: 10_000, now: () => clock });
    await transport.downloadSessions(null);
    expect(Object.keys(saved.at(-1)!)).toEqual(["b"]);
    // Not yet due: nothing is read by id.
    mocks.getDocsFromServer.mockResolvedValue({ docs: [] });
    mocks.getDocFromServer.mockReset();
    await transport.downloadSessions("2:0:b");
    expect(mocks.getDocFromServer).not.toHaveBeenCalled();
    // Due, still unreadable: the clock restarts.
    clock += 10_001;
    mocks.getDocFromServer.mockResolvedValue({ exists: () => true, data: () => ({ schemaVersion: 99 }) });
    expect((await transport.downloadSessions("2:0:b")).sessions).toEqual([]);
    expect(saved.at(-1)!.b!.at).toBe(clock);
    // Due again and now readable (a newer version of the app): it is taken, and forgotten.
    clock += 10_001;
    mocks.getDocFromServer.mockResolvedValue({ exists: () => true, data: () => ({ schemaVersion: EVENT_SCHEMA_VERSION, deviceId: "dev", startedAt: 1, endedAt: 2, events: [{}] }) });
    const result = await transport.downloadSessions("2:0:b");
    expect(result.sessions.map((s) => s.id)).toEqual(["b"]);
    expect(saved.at(-1)).toEqual({});
  });

  it("keeps a set-aside document that was read again when the page query then fails", async () => {
    let clock = 1_000;
    const store = { load: () => ({ b: { at: 0, reason: "x" } }), save: () => undefined };
    mocks.getDocFromServer.mockReset();
    mocks.getDocFromServer.mockResolvedValue({ exists: () => true, id: "b", data: () => ({ schemaVersion: EVENT_SCHEMA_VERSION, deviceId: "dev", startedAt: 1, endedAt: 2, events: [{}] }) });
    mocks.getDocsFromServer.mockRejectedValue(new Error("offline"));
    const t = createFirestoreTransport({ db, uid: "u", workspaceOf: () => null, unreadableStore: store, quarantineRetryMs: 10, now: () => clock });
    const result = await t.downloadSessions(null);
    expect(result.sessions.map((s) => s.id)).toEqual(["b"]);
    expect(result.error).toBeDefined();
  });

  it("a set-aside document survives a restart (the store), and a damaged store is the same as none", async () => {
    const kept = { s1: { at: 0, reason: "x" } };
    mocks.getDocsFromServer.mockResolvedValue({ docs: [] });
    mocks.getDocFromServer.mockReset();
    mocks.getDocFromServer.mockResolvedValue({ exists: () => false });
    const t = createFirestoreTransport({ db, uid: "u", workspaceOf: () => null, unreadableStore: { load: () => kept, save: () => undefined }, quarantineRetryMs: 1, now: () => 1_000 });
    await t.downloadSessions(null);
    expect(mocks.getDocFromServer).toHaveBeenCalledTimes(1); // the remembered one, by id
    expect(() => createFirestoreTransport({ db, uid: "u", workspaceOf: () => null, unreadableStore: { load: () => { throw new Error("bad"); }, save: () => undefined } })).not.toThrow();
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
    mocks.getDocFromServer.mockImplementation(async (ref: { path: unknown[] }) => ({ exists: () => ref.path[3] === "members" }));
    const t = createFirestoreTransport({ db, uid: "u", workspaceOf: () => "c1", alsoIn: () => ["c1", "c2"] });
    mocks.setDoc.mockReset();
    mocks.setDoc.mockRejectedValueOnce(denied).mockRejectedValueOnce(new Error("boom"));
    // c1: refused and the pack is missing there (quiet: nothing to report to yet); c2: a real failure.
    await expect(t.writeSummary(summary)).rejects.toThrow("boom");
  });
});
});

describe("a set-aside session stays set aside across page loads (MD-383)", () => {
  const sess = (id: string) => session(id);
  function store() {
    let saved: Record<string, { attempts: number; at: number }> = {};
    return { load: () => saved, save: (v: Record<string, { attempts: number; at: number }>) => void (saved = structuredClone(v)), peek: () => saved };
  }
  it("is not tried again after a restart until the wait is over, then gets three more tries", async () => {
    mocks.setDoc.mockRejectedValue(denied);
    mocks.getDocFromServer.mockResolvedValue({ exists: () => true, get: () => [{ id: "different" }] });
    const q = store();
    let clock = 1_000;
    const make = () => createFirestoreTransport({ db, uid: "u", workspaceOf: () => null, maxConflicts: 3, quarantineStore: q, quarantineRetryMs: 10_000, now: () => clock });
    const first = make();
    for (let i = 0; i < 3; i += 1) await expect(first.uploadSession(sess("s1"))).rejects.toMatchObject({ code: "conflict" });
    await expect(first.uploadSession(sess("s1"))).rejects.toMatchObject({ code: "quarantined" });
    // A restart: a new transport reads what was kept, and does not try again.
    mocks.setDoc.mockClear();
    const second = make();
    await expect(second.uploadSession(sess("s1"))).rejects.toMatchObject({ code: "quarantined" });
    expect(mocks.setDoc).not.toHaveBeenCalled();
    // After the wait it is tried again (and set aside again after three more refusals).
    clock += 10_001;
    await expect(second.uploadSession(sess("s1"))).rejects.toMatchObject({ code: "conflict" });
    expect(mocks.setDoc).toHaveBeenCalledTimes(1);
    expect(q.peek().s1?.attempts).toBe(1);
  });
  it("a damaged store is the same as none", () => {
    expect(() => createFirestoreTransport({ db, uid: "u", workspaceOf: () => null, quarantineStore: { load: () => { throw new Error("bad"); }, save: () => undefined } })).not.toThrow();
  });
});
