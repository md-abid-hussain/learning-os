import { describe, expect, it } from "vitest";
import type { Job } from "@learning-os/schema";
import { alwaysLeader, createJobRuntime, type JobChannel, type LeaderLock } from "./runtime";
import { NoRetryError } from "./types";
import { createMemoryJobStore } from "./testing";
import type { JobEvent } from "./types";

const gate = () => {
  let open!: () => void;
  const promise = new Promise<void>((r) => (open = r));
  return { promise, open };
};
const settle = () => new Promise((r) => setTimeout(r, 0));

function make(opts: Partial<Parameters<typeof createJobRuntime>[0]> = {}) {
  let t = 1_000;
  let n = 0;
  const store = opts.store ?? createMemoryJobStore();
  const rt = createJobRuntime({ store, lock: alwaysLeader(), now: () => (t += 1), newId: () => `j${++n}`, backoffMs: () => 0, pollMs: 1_000_000, setTimer: () => () => {}, reportEveryMs: 0, ...opts });
  return { rt, store, advance: (ms: number) => (t += ms) };
}

describe("the jobs runtime", () => {
  it("runs a queued job to done with progress, a checkpoint and its result", async () => {
    const { rt } = make();
    rt.register("source.ingest", async (ctx) => {
      ctx.report({ done: 1, total: 2, label: "reading" });
      await ctx.checkpoint("read");
      await settle();
      return { passages: 3 };
    });
    rt.start();
    const events: JobEvent[] = [];
    rt.subscribe((e) => events.push(e));
    const job = await rt.enqueue({ kind: "source.ingest" });
    await rt.idle();
    expect(await rt.get(job.id)).toMatchObject({ state: "done", step: "read", attempts: 1, result: { passages: 3 } });
    expect(events.map((e) => e.type)[0]).toBe("added");
  });

  it("runs at most one device job and three cloud jobs at a time", async () => {
    const { rt } = make();
    const g = gate();
    let live = 0;
    let peak = { device: 0, cloud: 0 };
    rt.register("unit.build", async (ctx) => {
      const where = ctx.job.where as "device" | "cloud";
      live += 1;
      peak = { ...peak, [where]: Math.max(peak[where], live) };
      await g.promise;
      live -= 1;
    });
    rt.start();
    for (let i = 0; i < 5; i++) await rt.enqueue({ kind: "unit.build", where: "cloud" });
    await settle();
    expect(peak.cloud).toBe(3);
    g.open();
    await rt.idle();
    expect((await rt.list({ state: "done" })).length).toBe(5);

    const { rt: rt2 } = make();
    const g2 = gate();
    let both = 0;
    let maxBoth = 0;
    rt2.register("unit.build", async () => {
      both += 1;
      maxBoth = Math.max(maxBoth, both);
      await g2.promise;
      both -= 1;
    });
    rt2.start();
    await rt2.enqueue({ kind: "unit.build", where: "device" });
    await rt2.enqueue({ kind: "unit.build", where: "device" });
    await settle();
    expect(maxBoth).toBe(1);
    g2.open();
    await settle();
  });

  it("retries a failing job with backoff, then fails it, and retry brings it back", async () => {
    const { rt, advance } = make({ backoffMs: () => 500, maxAttempts: 2 });
    let calls = 0;
    rt.register("suggest", async () => {
      calls += 1;
      throw new Error("boom");
    });
    rt.start();
    const job = await rt.enqueue({ kind: "suggest" });
    await settle();
    expect(calls).toBe(1);
    expect((await rt.get(job.id))!.state).toBe("queued");
    await rt.tick();
    expect(calls).toBe(1); // still backing off
    advance(600);
    await rt.idle();
    expect(await rt.get(job.id)).toMatchObject({ state: "failed", error: "boom", attempts: 2 });
    await rt.retry(job.id);
    await rt.idle();
    expect(calls).toBe(3);
  });

  it("aborts a paused job and ignores its late result; cancel stops the children too", async () => {
    const { rt } = make();
    const g = gate();
    let aborted = false;
    rt.register("unit.build", async (ctx) => {
      ctx.signal.addEventListener("abort", () => (aborted = true));
      await g.promise;
      return "late";
    });
    rt.start();
    const g3 = gate();
    rt.register("course.outline", async () => g3.promise);
    const parent = await rt.enqueue({ kind: "course.outline" });
    const child = await rt.enqueue({ kind: "unit.build", parentId: parent.id });
    await settle();
    await rt.pause(child.id);
    expect(aborted).toBe(true);
    g.open();
    await settle();
    expect((await rt.get(child.id))!.state).toBe("paused");
    await rt.resume(child.id);
    await rt.cancel(parent.id);
    expect((await rt.get(child.id))!.state).toBe("cancelled");
    g3.open();
  });

  it("pausing a running job does not use up its attempts, however often it is paused", async () => {
    const { rt } = make();
    let runs = 0;
    rt.register("unit.build", async (ctx) => {
      runs += 1;
      await new Promise<void>((resolve) => ctx.signal.addEventListener("abort", () => resolve(), { once: true }));
    });
    rt.start();
    const job = await rt.enqueue({ kind: "unit.build", where: "cloud" });
    for (let i = 0; i < 5; i++) {
      await settle();
      await rt.pause(job.id);
      await settle();
      expect((await rt.get(job.id))!.attempts).toBe(0);
      await rt.resume(job.id);
    }
    await settle();
    expect(runs).toBe(6);
    expect((await rt.get(job.id))!.attempts).toBe(1);
    await rt.cancel(job.id);
    await rt.idle();
  });

  it("restarts jobs a dead leader left running, from their checkpoint, without counting the lost attempt", async () => {
    const stale: Job = { id: "old", kind: "unit.build", params: {}, state: "running", progress: { done: 1, total: 4, label: "" }, where: "cloud", attempts: 1, step: "outline", createdAt: 1, updatedAt: 1 };
    const { rt } = make({ store: createMemoryJobStore([stale]) });
    let sawStep: string | undefined;
    rt.register("unit.build", async (ctx) => {
      sawStep = ctx.job.step;
      return "ok";
    });
    rt.start();
    await settle();
    await settle();
    expect(sawStep).toBe("outline");
    expect(await rt.get("old")).toMatchObject({ state: "done", attempts: 1 });
  });

  it("does not run jobs in a tab that is not the leader, and the leader picks up what that tab enqueued", async () => {
    const store = createMemoryJobStore();
    const never: LeaderLock = { acquire() {}, release() {} };
    const listeners: Array<(m: Parameters<JobChannel["post"]>[0]) => void> = [];
    const channelFor = (self: number): JobChannel => ({
      post: (m) => listeners.forEach((l, i) => i !== self && l(m)),
      listen: (l) => {
        listeners[self] = l;
        return () => {};
      },
      close: () => {},
    });
    const follower = make({ store, lock: never, channel: channelFor(0) });
    const leader = make({ store, lock: alwaysLeader(), channel: channelFor(1) });
    let ran = 0;
    for (const { rt } of [follower, leader])
      rt.register("suggest", async () => {
        ran += 1;
      });
    follower.rt.start();
    leader.rt.start();
    const job = await follower.rt.enqueue({ kind: "suggest" });
    await settle();
    await settle();
    expect(ran).toBe(1);
    expect((await leader.rt.get(job.id))!.state).toBe("done");
    expect(follower.rt.leader).toBe(false);
  });

  it("stops the leader's run when another tab cancels the job, not only the stored row", async () => {
    const store = createMemoryJobStore();
    const never: LeaderLock = { acquire() {}, release() {} };
    const listeners: Array<(m: Parameters<JobChannel["post"]>[0]) => void> = [];
    const channelFor = (self: number): JobChannel => ({
      post: (m) => listeners.forEach((l, i) => i !== self && l(m)),
      listen: (l) => {
        listeners[self] = l;
        return () => {};
      },
      close: () => {},
    });
    const follower = make({ store, lock: never, channel: channelFor(0) });
    const leader = make({ store, lock: alwaysLeader(), channel: channelFor(1) });
    let aborted = false;
    const started = gate();
    leader.rt.register("unit.build", async (ctx) => {
      started.open();
      await new Promise<void>((resolve) => ctx.signal.addEventListener("abort", () => resolve(), { once: true }));
      aborted = true;
      return "stopped";
    });
    follower.rt.start();
    leader.rt.start();
    const job = await follower.rt.enqueue({ kind: "unit.build", where: "cloud" });
    await started.promise;
    await follower.rt.cancel(job.id);
    await leader.rt.idle();
    expect(aborted).toBe(true);
    expect((await store.get(job.id))!.state).toBe("cancelled");
  });

  it("is idempotent for a caller-chosen id and rejects an unknown kind", async () => {
    const { rt } = make();
    const a = await rt.enqueue({ id: "same", kind: "suggest" });
    const b = await rt.enqueue({ id: "same", kind: "suggest" });
    expect(b).toEqual(a);
    await expect(rt.enqueue({ kind: "not-a-kind" as never })).rejects.toThrow();
  });

  it("fails a job with no handler rather than leaving it queued forever", async () => {
    const { rt } = make();
    rt.start();
    const job = await rt.enqueue({ kind: "audio.overview" });
    await settle();
    expect(await rt.get(job.id)).toMatchObject({ state: "failed", error: "no handler for audio.overview" });
  });

  it("stop puts running jobs back in the queue for the next leader", async () => {
    const { rt, store } = make();
    const g = gate();
    rt.register("unit.build", async () => {
      await g.promise;
    });
    rt.start();
    const job = await rt.enqueue({ kind: "unit.build" });
    await settle();
    await rt.stop();
    expect((await store.get(job.id))!.state).toBe("queued");
    g.open();
  });

  it("does not lose progress or a checkpoint when reports and checkpoints overlap on a slow store", async () => {
    const inner = createMemoryJobStore();
    const slow = (ms: number) => new Promise((r) => setTimeout(r, ms));
    let n = 0;
    const store = {
      ...inner,
      get: async (id: string) => {
        await slow(n++ % 3);
        return inner.get(id);
      },
      put: async (j: Job) => {
        await slow(n++ % 4);
        return inner.put(j);
      },
    };
    const { rt } = make({ store });
    rt.register("index.build", async (ctx) => {
      for (let i = 1; i <= 8; i++) {
        ctx.report({ done: i, total: 8, label: `${i} of 8` });
        void ctx.checkpoint(`s${i}`);
      }
      await ctx.checkpoint("last");
    });
    rt.start();
    const job = await rt.enqueue({ kind: "index.build" });
    await rt.idle();
    const done = (await inner.get(job.id))!;
    expect(done).toMatchObject({ state: "done", step: "last" });
    expect(done.progress).toMatchObject({ done: 8, total: 8 });
  });
});

describe("a failure that retrying cannot fix", () => {
  it("fails at once with NoRetryError, without spending the other attempts", async () => {
    let calls = 0;
    const { rt } = make({ maxAttempts: 3 });
    rt.register("source.ingest", async () => {
      calls += 1;
      throw new NoRetryError("blocked");
    });
    rt.start();
    const job = await rt.enqueue({ kind: "source.ingest" });
    await rt.idle();
    expect(calls).toBe(1);
    expect(await rt.get(job.id)).toMatchObject({ state: "failed", attempts: 1, error: "blocked" });
  });
});

describe("a NoRetryError while offline", () => {
  it("is held for the connection like any other failure, never lost", async () => {
    let online = false;
    let calls = 0;
    const { rt } = make({ isOffline: () => !online });
    rt.register("source.ingest", async () => {
      calls += 1;
      if (!online) throw new NoRetryError("Failed to fetch");
      return "ok";
    });
    rt.start();
    const job = await rt.enqueue({ kind: "source.ingest" });
    await rt.idle();
    expect(await rt.get(job.id)).toMatchObject({ state: "queued", attempts: 0 });
    online = true;
    await rt.resumeOffline();
    await rt.idle();
    expect(calls).toBe(2);
    expect((await rt.get(job.id))!.state).toBe("done");
  });
});

describe("jobs that fail only for lack of a connection", () => {
  it("are held without spending attempts, and run once when the connection returns", async () => {
    let online = false;
    let calls = 0;
    const { rt } = make({ isOffline: () => !online, maxAttempts: 3 });
    rt.register("source.ingest", async () => {
      calls += 1;
      if (!online) throw new Error("TypeError: Failed to fetch");
      return "ok";
    });
    rt.start();
    const job = await rt.enqueue({ kind: "source.ingest" });
    await rt.idle();
    // More passes than the attempt limit while offline: nothing runs again, nothing is spent.
    for (let i = 0; i < 10; i++) await rt.tick();
    await rt.idle();
    expect(calls).toBe(1);
    expect(await rt.get(job.id)).toMatchObject({ state: "queued", attempts: 0 });
    online = true;
    await Promise.all([rt.resumeOffline(), rt.resumeOffline()]); // an event that fires twice
    await rt.idle();
    expect(calls).toBe(2);
    expect(await rt.get(job.id)).toMatchObject({ state: "done", result: "ok" });
  });

  it("a failure that is not about the connection still counts, even while the browser is offline for another reason", async () => {
    const { rt } = make({ isOffline: () => false, maxAttempts: 2 });
    rt.register("source.ingest", async () => {
      throw new Error("bad input");
    });
    rt.start();
    const job = await rt.enqueue({ kind: "source.ingest" });
    await rt.idle();
    expect(await rt.get(job.id)).toMatchObject({ state: "failed", attempts: 2 });
  });

  it("a held job can be retried by hand at once", async () => {
    let online = false;
    let calls = 0;
    const { rt } = make({ isOffline: () => !online });
    rt.register("source.ingest", async () => {
      calls += 1;
      if (!online) throw new Error("Failed to fetch");
    });
    rt.start();
    const job = await rt.enqueue({ kind: "source.ingest" });
    await rt.idle();
    online = true;
    await rt.retry(job.id);
    await rt.idle();
    expect(calls).toBe(2);
    expect((await rt.get(job.id))!.state).toBe("done");
  });
});
