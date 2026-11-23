import { describe, expect, it } from "vitest";
import { createFakeJobs } from "./testing";
import type { JobEvent } from "./index";

describe("the fake jobs runtime", () => {
  it("runs a job to done and stores the result, with progress and checkpoints", async () => {
    const jobs = createFakeJobs();
    jobs.register("source.ingest", async (ctx) => {
      ctx.report({ done: 1, total: 2, label: "reading" });
      await ctx.checkpoint("read");
      return { passages: 3 };
    });
    const events: JobEvent[] = [];
    jobs.subscribe((e) => events.push(e));
    const queued = await jobs.enqueue({ kind: "source.ingest", params: { sourceId: "s1" } });
    expect(queued.state).toBe("queued");
    const done = await jobs.runNext();
    expect(done).toMatchObject({ state: "done", result: { passages: 3 }, step: "read", attempts: 1 });
    expect(events[0]!.type).toBe("added");
    expect(await jobs.runNext()).toBeUndefined();
  });

  it("is idempotent for a caller-chosen id", async () => {
    const jobs = createFakeJobs();
    const a = await jobs.enqueue({ id: "same", kind: "suggest" });
    const b = await jobs.enqueue({ id: "same", kind: "suggest" });
    expect(b).toEqual(a);
    expect(await jobs.list()).toHaveLength(1);
  });

  it("retries a throwing job up to the attempt limit, then fails it, and retry puts it back", async () => {
    const jobs = createFakeJobs({ maxAttempts: 2 });
    let calls = 0;
    jobs.register("suggest", async () => {
      calls++;
      throw new Error("boom");
    });
    await jobs.enqueue({ kind: "suggest" });
    const ran = await jobs.drain();
    expect(calls).toBe(2);
    expect(ran.map((j) => j.state)).toEqual(["queued", "failed"]);
    const failed = (await jobs.list())[0]!;
    expect(failed).toMatchObject({ state: "failed", error: "boom", attempts: 2 });
    expect(await jobs.retry(failed.id)).toMatchObject({ state: "queued", attempts: 0 });
  });

  it("fails a job whose kind has no handler", async () => {
    const jobs = createFakeJobs();
    await jobs.enqueue({ kind: "index.build" });
    expect(await jobs.runNext()).toMatchObject({ state: "failed", error: "no handler for index.build" });
  });

  it("pauses a running job, ignores its late result and resumes it from its last step", async () => {
    const jobs = createFakeJobs();
    const steps: string[] = [];
    jobs.register("unit.build", async (ctx) => {
      if (ctx.job.step === undefined) {
        await ctx.checkpoint("outline");
        steps.push("outline");
        await jobs.pause(ctx.job.id);
        expect(ctx.signal.aborted).toBe(true);
        return "late";
      }
      steps.push(`resumed after ${ctx.job.step}`);
      return "done";
    });
    const j = await jobs.enqueue({ kind: "unit.build" });
    expect(await jobs.runNext()).toMatchObject({ state: "paused", step: "outline" });
    expect((await jobs.get(j.id))!.result).toBeUndefined();
    await jobs.resume(j.id);
    expect(await jobs.runNext()).toMatchObject({ state: "done", result: "done" });
    expect(steps).toEqual(["outline", "resumed after outline"]);
  });

  it("cancels children with their parent and refuses illegal moves", async () => {
    const jobs = createFakeJobs();
    const parent = await jobs.enqueue({ kind: "course.outline" });
    const child = await jobs.enqueue({ kind: "unit.build", parentId: parent.id });
    await jobs.cancel(parent.id);
    expect((await jobs.get(child.id))!.state).toBe("cancelled");
    expect((await jobs.pause(parent.id))!.state).toBe("cancelled");
  });

  it("lets a handler queue children and filters by state", async () => {
    const jobs = createFakeJobs();
    jobs.register("course.outline", async (ctx) => {
      for (const u of ["u1", "u2"]) await ctx.enqueueChild({ kind: "unit.build", params: { unitId: u } });
    });
    jobs.register("unit.build", async () => "ok");
    await jobs.enqueue({ kind: "course.outline" });
    await jobs.drain();
    expect(await jobs.list({ state: "done" })).toHaveLength(3);
    expect(await jobs.list({ kind: "unit.build", state: ["done"] })).toHaveLength(2);
  });
});
