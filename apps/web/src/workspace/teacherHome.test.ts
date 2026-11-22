import { beforeEach, describe, expect, it, vi } from "vitest";
import { ACTIVE_WINDOW_MS, type LearnerSummary } from "./insights";

const io = vi.hoisted(() => ({
  batches: vi.fn(async (..._args: unknown[]) => [] as { id: string; name: string }[]),
  members: vi.fn(async (..._args: unknown[]) => [] as { uid: string; role: string; batchIds: string[]; displayName?: string }[]),
  assignments: vi.fn(async (..._args: unknown[]) => [] as { id: string; packId: string; version: number; batchIds: string[] }[]),
  tests: vi.fn(async (..._args: unknown[]) => [] as unknown[]),
  submissions: vi.fn(async (..._args: unknown[]) => [] as unknown[]),
  progress: vi.fn(async (..._args: unknown[]) => [] as LearnerSummary[]),
  get: vi.fn(async (..._args: unknown[]) => null as { pack: { concepts: { id: string; title: string }[]; questions?: unknown[] } } | null),
  list: vi.fn(async (..._args: unknown[]) => [] as { origin: string; savedAt: number; packId: string; version: number; title: string }[]),
}));

vi.mock("@/workspace/groups", () => ({
  listBatches: (...args: unknown[]) => io.batches(...args),
  listMembers: (...args: unknown[]) => io.members(...args),
}));
vi.mock("@/workspace/assignments", () => ({
  listAssignments: (...args: unknown[]) => io.assignments(...args),
}));
vi.mock("@/exam/tests", () => ({
  listTests: (...args: unknown[]) => io.tests(...args),
  listSubmissions: (...args: unknown[]) => io.submissions(...args),
}));
vi.mock("@/packs/store", () => ({
  getPackRepository: () => ({
    get: (...args: unknown[]) => io.get(...args),
    list: (...args: unknown[]) => io.list(...args),
  }),
}));
vi.mock("@/workspace/insights", async () => {
  const actual = await vi.importActual<typeof import("./insights")>("./insights");
  return { ...actual, loadProgress: (...args: unknown[]) => io.progress(...args) };
});

const { busiestQueue, loadTeacherHome, mergeBatchWeek, signalsForPack } = await import("./teacherHome");

describe("busiestQueue", () => {
  it("picks the test with the most written answers still to confirm", () => {
    expect(busiestQueue([{ testId: "a", count: 1 }, { testId: "b", count: 4 }, { testId: "c", count: 0 }])).toEqual({ testId: "b", count: 4 });
    expect(busiestQueue([{ testId: "a", count: 0 }])).toBeNull();
  });
});

const pack = {
  packId: "ratios",
  concepts: [{ id: "c", title: "Ratios" }],
  batches: [{ id: "b", name: "Morning", learners: [{ uid: "ada", name: "Ada" }] }],
  now: Date.UTC(2026, 10, 22),
};

const summary = (uid: string, level: number, lastActive: number | null): LearnerSummary => ({
  uid,
  asOf: pack.now,
  lastActive,
  mastery: { c: { level, attempts: 1 } },
  counts: { attempts: 1, correct: 1, conceptsStarted: 1, conceptsSecure: 0, activeDays: 1, aiOnDevice: 0, aiInCloud: 0 },
});

describe("signalsForPack", () => {
  it("adds nothing when the progress read failed, and still counts a successful empty read", () => {
    expect(signalsForPack({ ...pack, progress: null })).toBeNull();
    const read = signalsForPack({ ...pack, progress: [] });
    expect(read?.weeks).toEqual([{ batchId: "b", activeIds: [], active: 0, total: 1, level: null, mean: null }]);
    expect(read?.weak).toMatchObject({ title: "Ratios", below: 1, total: 1 });
  });

  it("names learners active inside the same 7-day window, and leaves out anyone older than that", () => {
    const read = signalsForPack({
      ...pack,
      batches: [{ id: "b", name: "Morning", learners: [{ uid: "ada", name: "Ada" }, { uid: "grace", name: "Grace" }, { uid: "lin", name: "Lin" }] }],
      progress: [summary("ada", 2, pack.now - 1_000), summary("grace", 3, pack.now - ACTIVE_WINDOW_MS), summary("lin", 3, pack.now - ACTIVE_WINDOW_MS - 1)],
      now: pack.now,
    });
    expect(read?.weeks[0]?.activeIds).toEqual(["ada", "grace"]);
    expect(read?.weeks[0]?.active).toBe(2);
  });
});

describe("mergeBatchWeek", () => {
  it("unions active learners from two packs and averages the levels that exist", () => {
    expect(mergeBatchWeek([
      { activeIds: ["ada"], total: 4, level: 1 },
      { activeIds: ["grace"], total: 4, level: 2 },
    ])).toEqual({ active: 2, total: 4, level: 2 });
    expect(mergeBatchWeek([
      { activeIds: ["ada"], total: 4, level: 1 },
      { activeIds: ["ada", "grace"], total: 4, level: null },
    ])).toEqual({ active: 2, total: 4, level: 1 });
  });

  it("represents a thrown member list as unknown counts", () => {
    expect(mergeBatchWeek(null)).toEqual({ active: null, total: null, level: null });
    expect(mergeBatchWeek([])).toEqual({ active: null, total: null, level: null });
  });
});

const learner = (uid: string) => ({ uid, role: "learner", batchIds: ["b"], displayName: uid });

describe("loadTeacherHome", () => {
  beforeEach(() => {
    io.batches.mockReset().mockResolvedValue([]);
    io.members.mockReset().mockResolvedValue([]);
    io.assignments.mockReset().mockResolvedValue([]);
    io.tests.mockReset().mockResolvedValue([]);
    io.submissions.mockReset().mockResolvedValue([]);
    io.progress.mockReset().mockResolvedValue([]);
    io.get.mockReset().mockResolvedValue(null);
    io.list.mockReset().mockResolvedValue([]);
  });

  it("unions active learners when one batch has two assignments", async () => {
    io.batches.mockResolvedValue([{ id: "b", name: "Morning" }]);
    io.members.mockResolvedValue([learner("ada"), learner("grace")]);
    io.assignments.mockResolvedValue([
      { id: "a1", packId: "ratios", version: 1, batchIds: ["b"] },
      { id: "a2", packId: "fractions", version: 1, batchIds: ["b"] },
    ]);
    io.get.mockImplementation(async (...args: unknown[]) => ({ pack: { concepts: [{ id: "c", title: String(args[1]) }] } }));
    io.progress.mockImplementation(async (...args: unknown[]) => (args[2] === "ratios" ? [summary("ada", 1, pack.now)] : [summary("grace", 3, pack.now)]));
    const home = await loadTeacherHome({} as never, "w", pack.now);
    expect(home.batches).toEqual([{ id: "b", name: "Morning", active: 2, total: 2, level: 2 }]);
  });

  it("lets a failed batch read throw, and leaves counts unknown when the member read throws", async () => {
    io.batches.mockRejectedValue(new Error("unavailable"));
    await expect(loadTeacherHome({} as never, "w", pack.now)).rejects.toThrow(/unavailable/);

    io.batches.mockResolvedValue([{ id: "b", name: "Morning" }]);
    io.members.mockRejectedValue(new Error("members unavailable"));
    io.assignments.mockResolvedValue([{ id: "a1", packId: "ratios", version: 1, batchIds: ["b"] }]);
    io.get.mockResolvedValue({ pack: { concepts: [{ id: "c", title: "Ratios" }] } });
    io.progress.mockResolvedValue([]);
    const home = await loadTeacherHome({} as never, "w", pack.now);
    expect(home.batches).toEqual([{ id: "b", name: "Morning", active: null, total: null, level: null }]);
    expect(home.weak).toBeNull();
    expect(io.progress).not.toHaveBeenCalled();
  });

  it("skips a pack whose progress could not be read, and still counts an empty progress read", async () => {
    io.batches.mockResolvedValue([{ id: "b", name: "Morning" }]);
    io.members.mockResolvedValue([learner("ada")]);
    io.assignments.mockResolvedValue([{ id: "a1", packId: "ratios", version: 1, batchIds: ["b"] }]);
    io.get.mockResolvedValue({ pack: { concepts: [{ id: "c", title: "Ratios" }] } });
    io.progress.mockRejectedValue(new Error("progress unavailable"));
    const failed = await loadTeacherHome({} as never, "w", pack.now);
    expect(failed.batches[0]).toMatchObject({ active: null, total: null, level: null });
    expect(failed.weak).toBeNull();

    io.progress.mockResolvedValue([]);
    const empty = await loadTeacherHome({} as never, "w", pack.now);
    expect(empty.batches[0]).toMatchObject({ active: 0, total: 1, level: null });
    expect(empty.weak).toMatchObject({ title: "Ratios", below: 1, total: 1 });
  });
});
