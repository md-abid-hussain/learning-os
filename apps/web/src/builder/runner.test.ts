import "fake-indexeddb/auto";
import type { BuildOutcome, PackBuilder } from "@learning-os/pack-builder";
import { PackSchema } from "@learning-os/schema";
import { beforeEach, describe, expect, it, vi } from "vitest";
import sample from "@/packs/samples/sample-math-8.json";
import { loadJob, loadSources, type BuilderJob } from "@/ai/buildStore";
import { getPackRepository } from "@/packs/store";

vi.mock("@/ai/runtime", () => ({ getKernel: () => null, getModelRoutes: () => null }));
const { cancelBuild, getSnapshot, isRunning, resumeBuild, setRunnerDeps, startBuild } = await import("./runner");

const pack = PackSchema.parse(sample);
const job: BuilderJob = { id: "lin-1", workspaceId: "w", kind: "draft", title: "Linear", profileId: "school-maths", level: "Grade 8", language: "English", tier: "standard", steps: { diagrams: true, verify: true }, createdAt: 1, updatedAt: 1 };
const report = (status: string) => ({ buildId: "lin-1", title: "Linear", status, steps: [], sections: [], flags: [], counts: { concepts: 1, questions: 1, workedExamples: 0, diagrams: 0 } });
const outcome = (status: "complete" | "paused", built = false): BuildOutcome => ({ status, report: report(status), state: {}, ...(built ? { built: { pack, checksum: "x" } } : {}) }) as unknown as BuildOutcome;

const saved: string[] = [];
function fakeBuilder(over: Partial<PackBuilder>): PackBuilder {
  return { start: async () => outcome("complete", true), resume: async () => outcome("complete", true), load: async () => undefined, store: {} as never, ...over };
}
beforeEach(() => {
  saved.length = 0;
  setRunnerDeps({ createBuilder: () => fakeBuilder({}), saveDraft: async (w, p) => void saved.push(`${w}/${p.id}`) });
});

describe("the build runner", () => {
  it("saves the sources and the job before it builds, then keeps the finished pack as a draft", async () => {
    await startBuild(job, [{ kind: "text", id: "pasted", text: "hello" }]);
    expect(await loadJob("lin-1")).toMatchObject({ kind: "build", workspaceId: "w" });
    expect(await loadSources("lin-1")).toHaveLength(1);
    expect(saved).toEqual([`w/${pack.id}`]);
    expect(getSnapshot("lin-1")).toMatchObject({ active: false, draftSaved: true, error: null });
    expect(isRunning("lin-1")).toBe(false);
  });

  it("does not save a draft for a build that paused, and does not start a second run while one is going", async () => {
    let release!: () => void;
    const start = vi.fn(() => new Promise<BuildOutcome>((resolve) => (release = () => resolve(outcome("paused")))));
    setRunnerDeps({ createBuilder: () => fakeBuilder({ start }), saveDraft: async (w, p) => void saved.push(`${w}/${p.id}`) });
    const first = startBuild(job, []);
    await vi.waitFor(() => expect(isRunning("lin-1")).toBe(true));
    await resumeBuild(job); // a second run for the same build is ignored
    expect(start).toHaveBeenCalledTimes(1);
    release();
    await first;
    expect(saved).toEqual([]);
    expect(getSnapshot("lin-1")).toMatchObject({ active: false, draftSaved: false });
  });

  it("cancel aborts the run in progress", async () => {
    let seen: AbortSignal | undefined;
    const start = vi.fn((request: { signal?: AbortSignal }) => {
      seen = request.signal;
      return new Promise<BuildOutcome>((resolve) => request.signal?.addEventListener("abort", () => resolve(outcome("paused"))));
    });
    setRunnerDeps({ createBuilder: () => fakeBuilder({ start: start as never }) });
    const run = startBuild(job, []);
    await vi.waitFor(() => expect(isRunning("lin-1")).toBe(true));
    cancelBuild("lin-1");
    await run;
    expect(seen?.aborted).toBe(true);
  });

  it("removes the job when the pack on this device cannot be read, and does not build", async () => {
    const start = vi.fn(async () => outcome("complete", true));
    setRunnerDeps({ createBuilder: () => fakeBuilder({ start: start as never }) });
    const repo = getPackRepository();
    const get = vi.spyOn(repo, "get").mockRejectedValueOnce(new Error("unreadable"));
    try {
      await expect(startBuild({ ...job, id: "lin-unread" }, [{ kind: "text", id: "pasted", text: "hello" }])).rejects.toThrow(/unreadable/);
      expect(await loadJob("lin-unread")).toBeUndefined();
      expect(await loadSources("lin-unread")).toBeUndefined();
      expect(start).not.toHaveBeenCalled();
      expect(getSnapshot("lin-unread").error).toMatch(/couldn't be read/);
    } finally {
      get.mockRestore();
    }
  });

  it("starts a first build with no previous pack when none is saved on this device", async () => {
    const start = vi.fn(async (_request: { options: { previous?: unknown } }) => outcome("complete"));
    setRunnerDeps({ createBuilder: () => fakeBuilder({ start: start as never }) });
    await startBuild({ ...job, id: "lin-first" }, []);
    expect(start.mock.calls[0]![0].options.previous).toBeUndefined();
  });

  it("keeps concept and question ids when the same pack is built again", async () => {
    const again = PackSchema.parse({ ...pack, id: "lin-again" });
    await getPackRepository().save("w", again, { origin: "local", version: 1 });
    const start = vi.fn(async (_request: { options: { previous?: { packId: string; concepts: { id: string }[]; questions: { id: string }[] } } }) => outcome("complete"));
    setRunnerDeps({ createBuilder: () => fakeBuilder({ start: start as never }) });
    await startBuild({ ...job, id: "lin-again" }, [{ kind: "text", id: "pasted", text: "hello" }]);
    const options = start.mock.calls[0]![0].options;
    expect(options.previous?.packId).toBe("lin-again");
    expect(options.previous?.concepts.map((concept) => concept.id)).toEqual(again.concepts.map((concept) => concept.id));
    expect(options.previous?.questions.map((question) => question.id)).toEqual(again.questions.map((question) => question.id));
  });

  it("says plainly when a resume has lost its sources, and never shows the builder's own error text", async () => {
    await resumeBuild({ ...job, id: "gone" });
    expect(getSnapshot("gone").error).toMatch(/no longer on this device/);
    setRunnerDeps({ createBuilder: () => fakeBuilder({ resume: async () => Promise.reject(new Error("boom: raw 500 text")) }) });
    await startBuild({ ...job, id: "t" }, [{ kind: "text", id: "x", text: "a" }]);
    await resumeBuild({ ...job, id: "t" });
    expect(getSnapshot("t").error).toBe("The build stopped. Your finished sections are kept; try again.");
  });
});
