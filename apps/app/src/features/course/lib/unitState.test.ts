import type { Job } from "@learning-os/schema";
import { describe, expect, it } from "vitest";
import { savedBuild } from "./testing";
import { buildProgress, stepsOf, summarizeBuild, unitState } from "./unitState";

const job = (state: Job["state"], over: Partial<Job> = {}): Job =>
  ({ id: `j-${state}`, kind: "unit.build", params: {}, state, progress: { done: 0, total: 0, label: "" }, where: "cloud", attempts: 1, createdAt: 1, updatedAt: 1, ...over }) as Job;

const build = (ready: number, total: number) => summarizeBuild(savedBuild("p", ready, total));

describe("unitState", () => {
  it("shows the step and the counts from the checkpoint while a build runs", () => {
    const view = unitState({ unit: { status: "building" }, build: build(7, 17), jobs: [job("running")], hasPack: false });
    expect(view).toMatchObject({ phase: "building", chip: "Building", line: "Writing sections · 7 of 17 ready", ready: 7, total: 17 });
    expect(view.steps.map((s) => [s.id, s.state])).toEqual([
      ["brief", "done"],
      ["outline", "done"],
      ["sections", "current"],
      ["diagrams", "todo"],
      ["saving", "todo"],
    ]);
    expect(view.steps[2]!.detail).toBe("7 of 17");
    expect(view.fraction).toBeGreaterThan(0.3);
    expect(view.fraction).toBeLessThan(0.7);
  });

  it("gives the same answer however often it is read: a reload shows exactly the state before it (C18)", () => {
    const input = { unit: { status: "building" as const }, build: build(8, 17), jobs: [job("running")], hasPack: false };
    expect(unitState(input)).toEqual(unitState(structuredClone(input)));
    // The job's own progress label plays no part: an old or missing label changes nothing.
    expect(unitState({ ...input, jobs: [job("running", { progress: { done: 1, total: 4, label: "picking up where it stopped" } })] }).line).toBe("Writing sections · 8 of 17 ready");
  });

  it("is on the study brief before any checkpoint, and waiting before the job starts", () => {
    expect(unitState({ unit: { status: "building" }, jobs: [job("running")], hasPack: false })).toMatchObject({ phase: "building", line: "Writing the study brief" });
    expect(unitState({ unit: { status: "outline" }, jobs: [job("queued")], hasPack: false })).toMatchObject({ phase: "waiting", line: "Waiting to build" });
    expect(unitState({ unit: { status: "building" }, build: build(3, 9), jobs: [job("queued")], hasPack: false }).line).toBe("Waiting to carry on · 3 of 9 ready");
    expect(unitState({ unit: { status: "failed", error: "x" }, build: build(3, 9), jobs: [job("queued", { error: "HTTP status: 503" })], hasPack: false }).line).toMatch(/^Trying again soon: The cloud is busy/);
  });

  it("a cancelled build is Stopped with what it finished, resumable (C17)", () => {
    const view = unitState({ unit: { status: "stopped", readyConcepts: 8 }, build: build(8, 17), jobs: [job("cancelled")], hasPack: false });
    expect(view).toMatchObject({ phase: "stopped", chip: "Stopped", line: "Stopped: 8 of 17 ready", resumable: true });
    // Even before the unit row is updated, a cancelled job with a checkpoint reads as stopped, never as a blank "Building" (S6).
    expect(unitState({ unit: { status: "building" }, build: build(8, 17), jobs: [job("cancelled")], hasPack: false }).phase).toBe("stopped");
    // A tab that closed mid-build with no job left to carry it on.
    expect(unitState({ unit: { status: "building" }, build: build(2, 5), hasPack: false }).line).toBe("Stopped: 2 of 5 ready");
    expect(unitState({ unit: { status: "stopped" }, hasPack: false }).line).toBe("Stopped before anything was ready");
    // After Discard: no checkpoint and the unit is "outline" again, so the old cancelled job no longer makes it stopped.
    expect(unitState({ unit: { status: "outline" }, jobs: [job("cancelled")], hasPack: false }).phase).toBe("not-built");
    // The stored count when the checkpoint has gone.
    expect(unitState({ unit: { status: "stopped", readyConcepts: 4 }, hasPack: false }).line).toBe("Stopped: 4 ready");
  });

  it("an active job wins over an older cancelled one, and paused says so", () => {
    const resumed = unitState({ unit: { status: "stopped" }, build: build(8, 17), jobs: [job("cancelled", { updatedAt: 9 }), job("running", { updatedAt: 1 })], hasPack: false });
    expect(resumed.phase).toBe("building");
    expect(unitState({ unit: { status: "building" }, build: build(8, 17), jobs: [job("paused")], hasPack: false })).toMatchObject({ phase: "paused", line: "Paused · 8 of 17 ready" });
  });

  it("a building or stopped unit with a partial pack can be opened; a finished one is just ready (C16)", () => {
    expect(unitState({ unit: { status: "building" }, build: build(8, 17), jobs: [job("running")], hasPack: false, hasPartial: true }).openable).toBe(true);
    expect(unitState({ unit: { status: "stopped" }, build: build(8, 17), hasPack: false, hasPartial: true })).toMatchObject({ phase: "stopped", openable: true });
    expect(unitState({ unit: { status: "ready" }, hasPack: true }).openable).toBe(false);
  });

  it("ready with a pack, not built without one, and a failure in plain words", () => {
    expect(unitState({ unit: { status: "ready" }, hasPack: true }).phase).toBe("ready");
    expect(unitState({ unit: { status: "ready" }, hasPack: false }).phase).toBe("not-built");
    expect(unitState({ unit: { status: "outline" }, hasPack: false }).phase).toBe("not-built");
    const failed = unitState({ unit: { status: "failed", error: "AppCheck 403" }, jobs: [job("failed")], hasPack: false });
    expect(failed).toMatchObject({ phase: "failed", chip: "Didn't finish" });
    expect(failed.error).toMatch(/App Check/);
    // A rebuild that failed or was cancelled leaves the earlier pack usable.
    expect(unitState({ unit: { status: "failed" }, build: build(1, 9), hasPack: true }).phase).toBe("ready");
  });

  it("leaves out steps the build skips, and reports progress in the same words", () => {
    const base = savedBuild("p", 2, 4);
    const withChecks = summarizeBuild({ ...base, options: { ...base.options, steps: { diagrams: false, verify: true }, profile: { ...base.options.profile, verifyNumeric: true } }, steps: { ...base.steps, verify: { status: "pending" } } });
    expect(stepsOf(withChecks).map((s) => s.id)).toEqual(["brief", "outline", "sections", "checks", "saving"]);
    expect(buildProgress(build(7, 17)).label).toBe("Writing sections · 7 of 17 ready");
    expect(buildProgress(undefined)).toMatchObject({ done: 0, total: 100, label: "Writing the study brief" });
  });
});
