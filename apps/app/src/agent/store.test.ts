import type { Proposal } from "@learning-os/schema";
import { MessageSchema, ThreadSchema } from "@learning-os/schema";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, personalDb } from "@/data/db";
import { readSearchEntry } from "@/data/searchEntry";
import { cpu } from "@/workers/cpu";

const enqueue = vi.fn(async (job: unknown) => job);
vi.mock("@/jobs/runtime", () => ({ getJobs: () => ({ enqueue }) }));
const runTask = vi.fn();
const runtime = { device: "ready", online: false, routePref: "auto" };
vi.mock("@/kernel/runtime", () => ({
  runTask: (...a: unknown[]) => runTask(...a),
  trackedKernel: () => ({}),
  getRuntimeState: () => runtime,
  deviceOnlyNow: () => false,
}));

import { askAgent } from "./ask";
import { loadCourseDraft } from "./courseDraft";
import { appendMessage, createThread, deleteThread, recentThreads, setProposalOutcome, threadMessages } from "./history";
import { liveRun } from "./live";
import { approveProposal, noteMarkdown } from "./proposals";

beforeEach(async () => {
  enqueue.mockClear();
  runTask.mockReset();
  await Promise.all([db.threads.clear(), db.messages.clear(), db.kv.clear(), db.courses.clear(), db.packs.clear(), db.sources.clear(), db.passages.clear(), personalDb.notes.clear()]);
  await cpu("bm25Clear", undefined as never);
});

describe("agent history", () => {
  it("saves threads per surface, newest first, and old rows count as the Tutor's", async () => {
    await createThread("library", "What is osmosis?", null, db, 1);
    await createThread("omnibar", "open notes", null, db, 2);
    await createThread("library", "  Lumen\n vs   Nanite ", null, db, 3);
    await db.threads.put({ id: "old", courseId: null, mode: "guide", scope: { course: true, sourceIds: [], web: false }, summary: "", messageCount: 0, updatedAt: 4 });
    expect((await recentThreads("library")).map((t) => t.title)).toEqual(["Lumen vs Nanite", "What is osmosis?"]);
    expect((await recentThreads("tutor")).map((t) => t.id)).toEqual(["old"]);
  });

  it("keeps steps, refs, proposals and Search suggestions with a message; rows still parse as the synced schema", async () => {
    const thread = await createThread("library", "q");
    await appendMessage(thread.id, { role: "user", text: "q" }, db, 10);
    const proposal: Proposal = { id: "p1", kind: "source", outcome: "pending", title: "UE docs", url: "https://dev.epicgames.com/x" };
    const m = await appendMessage(thread.id, { role: "tutor", text: "a [W1]", steps: [{ tool: "web_search", label: "Searched", outcome: "ok" }], refs: [{ label: "W1", title: "Docs", url: "https://dev.epicgames.com/x" }], proposals: [proposal], searchEntry: "<b>s</b>" }, db, 11);
    const rows = await threadMessages(thread.id);
    expect(rows.map((r) => r.role)).toEqual(["user", "tutor"]);
    expect(await readSearchEntry(m.id)).toBe("<b>s</b>");
    expect((await db.threads.get(thread.id))?.messageCount).toBe(2);
    const { threadId: _t, ...body } = rows[1]!;
    expect(MessageSchema.safeParse(body).success).toBe(true);
    expect(ThreadSchema.safeParse(await db.threads.get(thread.id)).success).toBe(true);

    await setProposalOutcome(m.id, "p1", "dismissed", {}, db, 20);
    expect((await db.messages.get(m.id))?.proposals?.[0]).toMatchObject({ outcome: "dismissed", decidedAt: 20 });

    // A long run's steps and refs are kept within the synced limits, so the message still syncs.
    const many = await appendMessage(thread.id, { role: "tutor", text: "x", steps: Array.from({ length: 70 }, (_, i) => ({ tool: "t", label: `s${i}`, outcome: "ok" as const })), refs: Array.from({ length: 50 }, (_, i) => ({ label: `P${i + 1}`, title: "t" })) });
    const { threadId: _m, ...manyBody } = (await db.messages.get(many.id))!;
    expect(MessageSchema.safeParse(manyBody).success).toBe(true);

    await deleteThread(thread.id);
    expect(await threadMessages(thread.id)).toEqual([]);
    expect(await readSearchEntry(m.id)).toBeUndefined();
  });
});

describe("approveProposal", () => {
  it("saves a note to the personal database only, with web citations as links", async () => {
    const refs = [{ label: "W1", title: "OS book", url: "https://ostep.org/sched" }, { label: "P1", title: "My notes", sourceId: "s1" }];
    await approveProposal({ id: "n1", kind: "note", outcome: "pending", title: "CPU scheduling", markdown: "Round robin uses slices [W1]. FIFO is simple [P1]." }, refs);
    const notes = await personalDb.notes.toArray();
    expect(notes).toHaveLength(1);
    expect(notes[0]!.text).toContain("## CPU scheduling");
    expect(notes[0]!.text).toContain("([OS book](https://ostep.org/sched))");
    expect(notes[0]!.text).not.toContain("[P1]");
  });

  it("saves a course draft and opens it in New course", async () => {
    const done = await approveProposal({ id: "c1", kind: "course", outcome: "pending", title: "UE 5.8 multiplayer", goal: "build a shooter", level: "beginner", units: [{ title: "Basics", topics: ["Editor", "Blueprints"] }], draftId: "dtest1" }, [{ label: "W1", title: "Docs", url: "https://dev.epicgames.com" }]);
    expect(done.navigate).toBe("/course/new?draft=dtest1");
    expect(await loadCourseDraft("dtest1")).toMatchObject({ title: "UE 5.8 multiplayer", units: [{ title: "Basics", topics: ["Editor", "Blueprints"], cites: [] }], citations: [{ label: "W1" }] });
    expect(await loadCourseDraft("missing")).toBeNull();
  });

  it("queues one build per unit", async () => {
    await db.courses.put({ id: "c-qa", title: "QA", tone: "cloud", unitIndex: 1, unitCount: 2, unitTitle: "A", cardsDue: 0, weakConcepts: [], updatedAt: 1, course: { id: "c-qa", title: "QA", units: [{ id: "u1", title: "A", order: 0, topics: [], status: "outline" }, { id: "u2", title: "B", order: 1, topics: [], status: "outline" }], exams: [], buildPrefs: { where: "cloud", auto: false, enrichWithWeb: false }, createdAt: 1, updatedAt: 1 } });
    const done = await approveProposal({ id: "b1", kind: "build", outcome: "pending", courseId: "c-qa", courseTitle: "QA", unitIds: ["u1", "u2"], unitTitles: ["A", "B"] }, []);
    expect(enqueue).toHaveBeenCalledTimes(2);
    expect(enqueue.mock.calls[0]![0]).toMatchObject({ kind: "unit.build", where: "cloud", params: { courseId: "c-qa", unitId: "u1" } });
    expect(done.navigate).toBe("/course/c-qa");
  });

  it("does not build again a unit built or started since the card was made", async () => {
    await db.courses.put({ id: "c-qa", title: "QA", tone: "cloud", unitIndex: 1, unitCount: 2, unitTitle: "A", cardsDue: 0, weakConcepts: [], updatedAt: 1, course: { id: "c-qa", title: "QA", units: [{ id: "u1", title: "A", order: 0, topics: [], status: "ready" }, { id: "u2", title: "B", order: 1, topics: [], status: "building" }, { id: "u3", title: "C", order: 2, topics: [], status: "outline" }], exams: [], buildPrefs: { where: "cloud", auto: false, enrichWithWeb: false }, createdAt: 1, updatedAt: 1 } });
    const card = { id: "b1", kind: "build" as const, outcome: "pending" as const, courseId: "c-qa", courseTitle: "QA", unitTitles: [] };
    await expect(approveProposal({ ...card, unitIds: ["u1", "u2"] }, [])).rejects.toThrow(/already built or building/);
    expect(enqueue).not.toHaveBeenCalled();
    await approveProposal({ ...card, unitIds: ["u1", "u3"] }, []);
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(enqueue.mock.calls[0]![0]).toMatchObject({ params: { unitId: "u3" } });
  });

  it("drops library marks and keeps a note without web sources plain", () => {
    expect(noteMarkdown("A [P1].", [])).toBe("A.");
  });
});

describe("askAgent offline", () => {
  it("answers on the device from the learner's sources, says so, and saves both sides", async () => {
    await db.sources.put({ id: "s1", kind: "note", title: "Biology", keyTerms: [], passageCount: 1, status: "ready", createdAt: 1 });
    await db.passages.put({ id: "s1-0", sourceId: "s1", ord: 0, text: "Osmosis is the movement of water across a membrane.", tokens: 12 });
    runTask.mockImplementation(async (_task: unknown, onChunk?: (t: string) => void) => {
      onChunk?.("Water moves across a membrane [P1].");
      return { status: "done", text: "Water moves across a membrane [P1].", trace: {}, usage: {} };
    });
    const thread = await createThread("library", "What is osmosis?");
    await askAgent({ surface: "library", scope: { web: "auto" }, question: "What is osmosis?", threadId: thread.id });
    const rows = await threadMessages(thread.id);
    expect(rows.map((r) => r.role)).toEqual(["user", "tutor"]);
    expect(rows[1]).toMatchObject({ text: "Water moves across a membrane [P1].", trace: { target: "device" }, steps: [{ tool: "device", label: "Answered on this device from 1 passage" }] });
    expect(runTask).toHaveBeenCalledWith(expect.objectContaining({ kind: "tutor.turn" }), expect.any(Function));
    expect(liveRun(thread.id)).toBeUndefined();
  });

  it("offline with no device model: says so at once, never queues an answer that would not come back (MD-481)", async () => {
    await db.sources.put({ id: "s1", kind: "note", title: "Biology", keyTerms: [], passageCount: 1, status: "ready", createdAt: 1 });
    await db.passages.put({ id: "s1-0", sourceId: "s1", ord: 0, text: "Osmosis is the movement of water across a membrane.", tokens: 12 });
    const { KernelError } = await import("@learning-os/kernel");
    runTask.mockRejectedValue(new KernelError("OFFLINE", { action: "reject", code: "OFFLINE", reason: "offline" }));
    const thread = await createThread("library", "What is osmosis?");
    await askAgent({ surface: "library", scope: { web: "auto" }, question: "What is osmosis?", threadId: thread.id });
    expect(runTask).toHaveBeenCalledWith(expect.objectContaining({ queueIfOffline: false }), expect.any(Function));
    const rows = await threadMessages(thread.id);
    expect(rows.map((r) => r.role)).toEqual(["user", "tutor"]);
    expect(rows[1]?.text).toMatch(/offline, and this browser has no on-device model/);
  });

  it("ends a run that throws with an error the learner can retry, never stuck busy", async () => {
    runTask.mockRejectedValue(new Error("disk full"));
    await db.sources.put({ id: "s1", kind: "note", title: "Biology", keyTerms: [], passageCount: 1, status: "ready", createdAt: 1 });
    await db.passages.put({ id: "s1-0", sourceId: "s1", ord: 0, text: "Osmosis is the movement of water across a membrane.", tokens: 12 });
    const thread = await createThread("library", "What is osmosis?");
    const put = db.messages.put.bind(db.messages);
    let calls = 0;
    // The question saves; saving the answer fails.
    const spy = vi.spyOn(db.messages, "put").mockImplementation(((...args: Parameters<typeof put>) => ((calls += 1) === 1 ? put(...args) : Promise.reject(new Error("quota")))) as typeof put);
    await askAgent({ surface: "library", scope: { web: "auto" }, question: "What is osmosis?", threadId: thread.id });
    spy.mockRestore();
    expect(liveRun(thread.id)?.error).toMatch(/did not come through/);
  });
});
