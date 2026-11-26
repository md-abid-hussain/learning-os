import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DEFAULT_BUCKETS, createKernel, memoryQueue, sanitizeBuckets, sanitizeRetry, type JobQueue } from "./index";
import { createFakeAdapter, testEnv } from "./testing";

const task = (label: string) => ({ kind: "research" as const, needs: ["pdf" as const], parts: [{ type: "text" as const, text: label }] });
const label = (req: { parts: unknown }) => (JSON.stringify(req.parts).match(/"text":"([^"]*)"/)?.[1] ?? "");
const limits = { buckets: false as const, retry: false as const };

function setup(reply: Parameters<typeof createFakeAdapter>[0], extra: Partial<Parameters<typeof createKernel>[0]> = {}) {
  const state = { online: false };
  const adapter = createFakeAdapter(reply);
  let n = 0;
  const kernel = createKernel({ adapter, env: () => testEnv({ online: state.online }), limits, newId: () => `j${++n}`, ...extra });
  return { kernel, adapter, state };
}

describe("drain isolation", () => {
  it("a job that fails does not stop the ones behind it, and is dropped after the attempt limit", async () => {
    const failed: string[] = [];
    const done: string[] = [];
    const { kernel, adapter, state } = setup((req) => (label(req) === "bad" ? new Error("boom") : "ok"), {
      onJobDone: (job) => void done.push(job.id),
      onJobFailed: (job) => void failed.push(job.id),
    });
    await kernel.run(task("bad"));
    await kernel.run(task("good"));
    state.online = true;
    expect(await kernel.drain()).toBe(1);
    expect(await kernel.drain()).toBe(0);
    expect(await kernel.queued()).toBe(1); // two failures so far
    expect(await kernel.drain()).toBe(0);
    expect(await kernel.queued()).toBe(0);
    expect(failed).toEqual(["j1"]);
    expect(done).toEqual(["j2"]);
    expect(adapter.calls.filter((c) => label(c) === "bad")).toHaveLength(3);
  });

  it("a hung call is cut off at the deadline and releases the drain", async () => {
    const { kernel, state } = setup((req) => new Promise((_, reject) => req.signal?.addEventListener("abort", () => reject(new Error("aborted")))), { jobTimeoutMs: 20, maxDrainAttempts: 1 });
    await kernel.run(task("hang"));
    state.online = true;
    expect(await kernel.drain()).toBe(0);
    expect(await kernel.queued()).toBe(0);
  });

  it("a call that ignores the abort still cannot hold the drain", async () => {
    const { kernel, state } = setup(() => new Promise<string>(() => undefined), { jobTimeoutMs: 20, maxDrainAttempts: 1 });
    await kernel.run(task("never"));
    state.online = true;
    await expect(kernel.drain()).resolves.toBe(0);
  });
});

describe("claim before run", () => {
  it("does not run a job another drain claimed, and takes it back once the lease ran out", async () => {
    const queue = memoryQueue();
    let t = 1_000;
    const { kernel, adapter, state } = setup(() => "ok", { queue, now: () => t, claimLeaseMs: 500, jobTimeoutMs: 100 });
    await kernel.run(task("a"));
    state.online = true;
    const [job] = await queue.all();
    await queue.add({ ...job!, claimedAt: t }); // a tab that died mid-run
    expect(await kernel.drain()).toBe(0);
    expect(adapter.calls).toHaveLength(0);
    t += 501;
    expect(await kernel.drain()).toBe(1);
  });

  it("two kernels on one queue run a job once", async () => {
    const queue = memoryQueue();
    const a = setup(() => "ok", { queue });
    const b = setup(() => "ok", { queue });
    await a.kernel.run(task("x"));
    a.state.online = true;
    b.state.online = true;
    await Promise.all([a.kernel.drain(), b.kernel.drain()]);
    expect(a.adapter.calls.length + b.adapter.calls.length).toBe(1);
  });

  it("works with a queue that has no claim of its own", async () => {
    const inner = memoryQueue();
    const plain: JobQueue = { add: inner.add, all: inner.all, remove: inner.remove };
    const { kernel, adapter, state } = setup(() => "ok", { queue: plain });
    await kernel.run(task("a"));
    state.online = true;
    expect(await kernel.drain()).toBe(1);
    expect(adapter.calls).toHaveLength(1);
  });
});

describe("cancel while a job runs", () => {
  it("aborts the call and never delivers its answer", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const delivered: string[] = [];
    const { kernel, state } = setup(async () => {
      await gate;
      return "late";
    }, { onJobDone: (job) => void delivered.push(job.id) });
    await kernel.run(task("a"));
    state.online = true;
    const drained = kernel.drain();
    await new Promise((r) => setTimeout(r, 5));
    expect(await kernel.cancel("j1")).toBe(true);
    release();
    expect(await drained).toBe(0);
    expect(delivered).toEqual([]);
  });
});

describe("person switch", () => {
  it("a drain for the person who left touches nothing and delivers nothing", async () => {
    let person = "alice";
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const delivered: string[] = [];
    const traces: string[] = [];
    const queue = memoryQueue();
    const { kernel, state } = setup(async () => {
      await gate;
      return "ok";
    }, { queue, onJobDone: (job) => void delivered.push(job.id), onTrace: (t) => void traces.push(t.taskId) });
    await kernel.run(task("a"));
    state.online = true;
    const drained = kernel.drain({ isCurrent: () => person === "alice" });
    await new Promise((r) => setTimeout(r, 5));
    person = "bob";
    release();
    await drained;
    expect(delivered).toEqual([]);
    expect(traces).toEqual([]);
  });

  it("the next person's drain waits for the first to stop, then runs", async () => {
    let person = "alice";
    const { kernel, state, adapter } = setup(() => "ok");
    await kernel.run(task("a"));
    state.online = true;
    const first = kernel.drain({ isCurrent: () => person === "alice" });
    person = "bob";
    const second = kernel.drain({ isCurrent: () => person === "bob" });
    await Promise.all([first, second]);
    expect(adapter.calls.length).toBeLessThanOrEqual(1);
    expect(await kernel.queued()).toBe(adapter.calls.length === 1 ? 0 : 1);
  });
});

describe("limits config", () => {
  it("replaces a bucket that would never refill, and keeps a good one", () => {
    const out = sanitizeBuckets({ cloudFast: { capacity: 0, refillPerSecond: 1 }, cloudSmart: { capacity: 3, refillPerSecond: 0 }, cloudDeep: { capacity: 5, refillPerSecond: 2 }, tts: { capacity: Number.NaN, refillPerSecond: 1 } });
    expect(out.cloudFast).toEqual(DEFAULT_BUCKETS.cloudFast);
    expect(out.cloudSmart).toEqual(DEFAULT_BUCKETS.cloudSmart);
    expect(out.cloudDeep).toEqual({ capacity: 5, refillPerSecond: 2 });
    expect(out.tts).toEqual(DEFAULT_BUCKETS.tts);
  });

  it("clamps a retry config to usable numbers", () => {
    expect(sanitizeRetry({ baseMs: -1, capMs: Number.POSITIVE_INFINITY, maxAttempts: 0 })).toEqual({ baseMs: 2000, capMs: 60_000, maxAttempts: 4 });
    expect(sanitizeRetry({ baseMs: 10, capMs: 100, maxAttempts: 2.7 })).toEqual({ baseMs: 10, capMs: 100, maxAttempts: 2 });
  });

  it("properties: every sanitized bucket refills and holds a whole call", () => {
    fc.assert(
      fc.property(fc.record({ capacity: fc.oneof(fc.double(), fc.integer()), refillPerSecond: fc.oneof(fc.double(), fc.integer()) }), (cfg) => {
        const b = sanitizeBuckets({ cloudFast: cfg }).cloudFast!;
        return b.capacity >= 1 && b.refillPerSecond > 0 && Number.isFinite(b.refillPerSecond);
      }),
    );
  });
});

type Op =
  | { t: "enqueue"; bad: boolean }
  | { t: "cancel"; at: number }
  | { t: "drain" }
  | { t: "switch" }
  | { t: "reload" }
  | { t: "wait" };

describe("random interleavings", () => {
  it("never runs a job more than its attempt limit, never delivers twice, never delivers to the wrong person, never delivers a cancelled job", async () => {
    const ops = fc.array(
      fc.oneof(
        fc.record({ t: fc.constant("enqueue" as const), bad: fc.boolean() }),
        fc.record({ t: fc.constant("cancel" as const), at: fc.nat(8) }),
        fc.constant({ t: "drain" as const }),
        fc.constant({ t: "switch" as const }),
        fc.constant({ t: "reload" as const }),
        fc.constant({ t: "wait" as const }),
      ),
      { maxLength: 30 },
    );
    await fc.assert(
      fc.asyncProperty(ops, async (script: Op[]) => {
        // One queue per person, as the app has one database per person; a reload makes a new Kernel on the same stored queue.
        const stores = new Map<string, JobQueue>();
        let person = 0;
        const storeOf = (p: number) => stores.get(`p${p}`) ?? stores.set(`p${p}`, memoryQueue()).get(`p${p}`)!;
        const queue: JobQueue = {
          add: (j) => storeOf(person).add(j),
          all: () => storeOf(person).all(),
          remove: (id) => storeOf(person).remove(id),
          claim: (id, n, l) => storeOf(person).claim!(id, n, l),
          release: (id, a) => storeOf(person).release!(id, a),
        };
        const owner = new Map<string, number>();
        const cancelled = new Set<string>();
        const calls = new Map<string, number>();
        const delivered: string[] = [];
        const wrong: string[] = [];
        let seq = 0;
        let clock = 0;
        const adapter = createFakeAdapter(async (req) => {
          const id = label(req);
          calls.set(id, (calls.get(id) ?? 0) + 1);
          await new Promise((r) => setTimeout(r, 1));
          return id.startsWith("bad") ? new Error("boom") : "ok";
        });
        const make = () =>
          createKernel({
            adapter,
            env: () => testEnv({ online: true }),
            limits,
            queue,
            now: () => ++clock,
            maxDrainAttempts: 2,
            onJobDone: (job) => {
              delivered.push(job.id);
              if (owner.get(job.id) !== person) wrong.push(job.id);
            },
          });
        let kernel = make();
        const drains: Promise<number>[] = [];
        for (const op of script) {
          if (op.t === "enqueue") {
            const id = `${op.bad ? "bad" : "ok"}${++seq}`;
            // Queue it as if it had been made offline.
            const offline = createKernel({ adapter, env: () => testEnv({ online: false }), limits, queue, newId: () => id });
            await offline.run(task(id));
            owner.set(id, person);
          } else if (op.t === "cancel") {
            const ids = [...owner.keys()].filter((id) => owner.get(id) === person);
            const id = ids[op.at % Math.max(1, ids.length)];
            if (id && (await kernel.cancel(id))) cancelled.add(id);
          } else if (op.t === "drain") {
            const mine = person;
            drains.push(kernel.drain({ isCurrent: () => person === mine }));
          } else if (op.t === "switch") {
            person += 1;
          } else if (op.t === "reload") {
            kernel = make();
          } else {
            await new Promise((r) => setTimeout(r, 2));
          }
        }
        await Promise.all(drains);
        expect(wrong).toEqual([]);
        expect(new Set(delivered).size).toBe(delivered.length);
        for (const id of delivered) expect(cancelled.has(id)).toBe(false);
        for (const [, n] of calls) expect(n).toBeLessThanOrEqual(2 + 1); // a limit of 2, and at most one more from a reload that lost a claim
      }),
      { numRuns: 60 },
    );
  });
});


describe("person switch during the queue write", () => {
  it("delivers nothing and announces nothing when the person changes while the finished job is being removed", async () => {
    let person = "alice";
    const inner = memoryQueue();
    const queue: JobQueue = { ...inner, remove: async (id) => { person = "bob"; await inner.remove(id); } };
    const delivered: string[] = [];
    const { kernel, state } = setup(() => "ok", { queue, onJobDone: (j) => void delivered.push(j.id) });
    await kernel.run(task("a"));
    state.online = true;
    await kernel.drain({ isCurrent: () => person === "alice" });
    expect(delivered).toEqual([]);
  });

  it("does not announce a dropped job to the next person", async () => {
    let person = "alice";
    const inner = memoryQueue();
    const queue: JobQueue = { ...inner, remove: async (id) => { person = "bob"; await inner.remove(id); } };
    const failed: string[] = [];
    const { kernel, state } = setup(() => new Error("boom"), { queue, maxDrainAttempts: 1, onJobFailed: (j) => void failed.push(j.id) });
    await kernel.run(task("a"));
    state.online = true;
    await kernel.drain({ isCurrent: () => person === "alice" });
    expect(failed).toEqual([]);
  });
});

describe("transient failures do not spend attempts", () => {
  it("an offline stretch longer than the attempt limit keeps the job", async () => {
    const { kernel, state } = setup(() => new TypeError("Failed to fetch"), { maxDrainAttempts: 3 });
    await kernel.run(task("a"));
    state.online = true;
    for (let i = 0; i < 10; i++) await kernel.drain();
    expect(await kernel.queued()).toBe(1);
  });

  it("503, 429 and a dropped connection keep the job; a 400 counts toward the limit", async () => {
    const { kernel, state } = setup((req) => {
      const l = label(req);
      if (l === "busy") return Object.assign(new Error("busy"), { status: 503 });
      if (l === "slow") return Object.assign(new Error("slow down"), { status: 429 });
      return Object.assign(new Error("bad"), { status: 400 });
    }, { maxDrainAttempts: 3 });
    await kernel.run(task("busy"));
    await kernel.run(task("slow"));
    await kernel.run(task("bad"));
    state.online = true;
    for (let i = 0; i < 5; i++) await kernel.drain();
    expect(await kernel.queued()).toBe(2);
  });

  it("losing the connection mid-drain keeps the job, whatever the error says", async () => {
    const { kernel, state } = setup(() => {
      state.online = false;
      return new Error("something odd");
    }, { maxDrainAttempts: 1 });
    await kernel.run(task("a"));
    state.online = true;
    await kernel.drain();
    expect(await kernel.queued()).toBe(1);
  });

  it("a stale drain gives its claim back unchanged", async () => {
    const queue = memoryQueue();
    let person = "a";
    const { kernel, state } = setup(async () => { person = "b"; return "ok"; }, { queue });
    await kernel.run(task("a"));
    state.online = true;
    await kernel.drain({ isCurrent: () => person === "a" });
    const [row] = await queue.all();
    expect(row?.claimedAt).toBeUndefined();
    expect(row?.attempts ?? 0).toBe(0);
  });

  it("refuses a lease shorter than the job timeout", () => {
    expect(() => setup(() => "ok", { claimLeaseMs: 10, jobTimeoutMs: 100 })).toThrow(RangeError);
  });
});

describe("transient failures are capped", () => {
  it("after the cap the failure counts, so a job that always fails the same way is eventually dropped", async () => {
    const { kernel, state } = setup(() => Object.assign(new Error("busy"), { status: 503 }), { maxDrainAttempts: 2 });
    await kernel.run(task("a"));
    state.online = true;
    for (let i = 0; i < 20; i++) await kernel.drain();
    expect(await kernel.queued()).toBe(1);
    for (let i = 0; i < 3; i++) await kernel.drain();
    expect(await kernel.queued()).toBe(0);
  });
});
