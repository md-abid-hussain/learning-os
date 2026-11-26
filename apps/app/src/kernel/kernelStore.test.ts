import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { createKernel, type Env, type ModelAdapter, type QueuedJob, type Trace } from "@learning-os/kernel";
import { describe, expect, it } from "vitest";
import { deleteKernelStore, JOB_MAX_AGE_MS, JOB_MAX_COUNT, TRACE_MAX_AGE_MS, TRACE_MAX_COUNT, openKernelStore } from "./kernelStore";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 10, 20, 12);

/** A browser's database that outlives one `openKernelStore`, like a page reload does. */
function browser() {
  const factory = new IDBFactory();
  return (now = () => NOW) => openKernelStore("kernel", { indexedDB: factory, IDBKeyRange }, now);
}

const job = (id: string, queuedAt = NOW): QueuedJob => ({
  id,
  queuedAt,
  task: { kind: "research", parts: [{ type: "text", text: `question ${id}` }], signal: new AbortController().signal },
});

const trace = (n: number, startedAt = NOW + n): Trace => ({
  taskId: `t${n}`,
  kind: "explain",
  target: "device",
  plannedTarget: "device",
  mode: "PREFER_ON_DEVICE",
  modelClass: "device",
  reason: "local-model-ready",
  chunked: false,
  fellBack: false,
  startedAt,
  firstChunkMs: 300,
  latencyMs: 1200,
  inTokensEst: 10,
  outTokensEst: 20,
});

describe("waiting tasks survive a restart", () => {
  it("brings back a task queued before the page closed, without its abort signal", async () => {
    const open = browser();
    await open().jobs.add(job("a"));
    const after = await open().jobs.all();
    expect(after.map((j) => j.id)).toEqual(["a"]);
    expect(after[0]?.task.signal).toBeUndefined();
    expect(after[0]?.task.parts).toEqual([{ type: "text", text: "question a" }]);
  });

  it("replays once: a new Kernel runs the restored task when the connection is back, and the queue is then empty", async () => {
    const open = browser();
    const offline: Env = { platform: "web", online: false, device: "unavailable", deviceSpeed: "unknown", policyDeviceOnly: false, cloudBudgetExhausted: false };
    const calls: string[] = [];
    const adapter: ModelAdapter = {
      generate: async (req) => {
        calls.push(req.parts[0]?.type === "text" ? req.parts[0].text : "");
        return { text: "answer", source: "cloud" };
      },
    };

    // Before the restart: offline, the task waits.
    const first = createKernel({ adapter, env: () => offline, queue: open().jobs, newId: () => "job-1" });
    const queued = await first.run({ kind: "research", parts: [{ type: "text", text: "why is the sky blue" }] });
    expect(queued.status).toBe("queued");
    expect(calls).toEqual([]);

    // After the restart: a fresh store and Kernel, online. Two drains at once still run it once.
    const done: string[] = [];
    const second = createKernel({
      adapter,
      env: () => ({ ...offline, online: true }),
      queue: open().jobs,
      onJobDone: (j) => done.push(j.id),
    });
    expect(await second.queued()).toBe(1);
    const [a, b] = await Promise.all([second.drain(), second.drain()]);
    expect(a).toBe(1);
    expect(b).toBe(1);
    expect(calls).toEqual(["why is the sky blue"]);
    expect(done).toEqual(["job-1"]);
    expect(await second.queued()).toBe(0);

    // A third start finds nothing to replay.
    expect(await createKernel({ adapter, env: () => ({ ...offline, online: true }), queue: open().jobs }).drain()).toBe(0);
    expect(calls).toHaveLength(1);
  });

  it("a task cancelled before the restart does not come back", async () => {
    const open = browser();
    const store = open();
    await store.jobs.add(job("a"));
    await store.jobs.remove("a");
    expect(await open().jobs.all()).toEqual([]);
  });

  it("drops tasks older than the age limit and keeps the newest when there are too many", async () => {
    const open = browser();
    const store = open();
    await store.jobs.add(job("stale", NOW - JOB_MAX_AGE_MS - 1));
    await store.jobs.add(job("fresh", NOW - DAY));
    expect((await open().jobs.all()).map((j) => j.id)).toEqual(["fresh"]);

    for (let i = 0; i < JOB_MAX_COUNT + 5; i++) await store.jobs.add(job(`j${i}`, NOW + i));
    const kept = await open().jobs.all();
    expect(kept).toHaveLength(JOB_MAX_COUNT);
    expect(kept.at(-1)?.id).toBe(`j${JOB_MAX_COUNT + 4}`);
    expect(kept.some((j) => j.id === "j0")).toBe(false);
  });

  it("skips a stored row that is not a task instead of running it", async () => {
    const open = browser();
    const store = open();
    await store.jobs.add({ id: "bad", queuedAt: NOW, task: { kind: "research" } } as unknown as QueuedJob);
    await store.jobs.add(job("good"));
    expect((await open().jobs.all()).map((j) => j.id)).toEqual(["good"]);
  });
});

describe("traces survive a restart", () => {
  it("returns them newest first with the metered flag", async () => {
    const open = browser();
    const store = open();
    await store.addTrace(trace(1), true);
    await store.addTrace(trace(2), false);
    const back = await open().traces();
    expect(back.map((t) => t.taskId)).toEqual(["t2", "t1"]);
    expect(back.map((t) => t.metered)).toEqual([false, true]);
    expect(await open().traces(1)).toHaveLength(1);
  });

  it("keeps at most TRACE_MAX_COUNT and nothing older than the age limit", async () => {
    const open = browser();
    const store = open();
    await store.addTrace(trace(0, NOW - TRACE_MAX_AGE_MS - DAY), true);
    for (let i = 1; i <= TRACE_MAX_COUNT + 30; i++) await store.addTrace(trace(i), true);
    const back = await open().traces();
    expect(back.some((t) => t.taskId === "t0")).toBe(false);
    expect(back.length).toBeLessThanOrEqual(TRACE_MAX_COUNT);
    expect(back[0]?.taskId).toBe(`t${TRACE_MAX_COUNT + 30}`);
  }, 30_000);

  it("clear empties both tables", async () => {
    const open = browser();
    const store = open();
    await store.jobs.add(job("a"));
    await store.addTrace(trace(1), true);
    await store.clear();
    expect(await open().jobs.all()).toEqual([]);
    expect(await open().traces()).toEqual([]);
  });
});

describe("when IndexedDB is not available", () => {
  it("falls back to memory without throwing", async () => {
    const store = openKernelStore("broken", { indexedDB: {} as IDBFactory });
    await store.jobs.add(job("a"));
    expect((await store.jobs.all()).map((j) => j.id)).toEqual(["a"]);
    await store.jobs.remove("a");
    expect(await store.jobs.all()).toEqual([]);
    await store.addTrace(trace(1), true);
    expect(await store.traces()).toEqual([]);
  });
});

describe("one database per person", () => {
  it("never shows one person's tasks or traces to another, and deleting removes them", async () => {
    const factory = new IDBFactory();
    const options = { indexedDB: factory, IDBKeyRange };
    const alice = openKernelStore("learning-os-kernel-alice", options);
    await alice.jobs.add(job("a"));
    await alice.addTrace(trace(1), true);
    alice.close();

    const bob = openKernelStore("learning-os-kernel-bob", options);
    expect(await bob.jobs.all()).toEqual([]);
    expect(await bob.traces()).toEqual([]);
    bob.close();

    await deleteKernelStore("learning-os-kernel-alice", options);
    const again = openKernelStore("learning-os-kernel-alice", options);
    expect(await again.jobs.all()).toEqual([]);
    expect(await again.traces()).toEqual([]);
  });
});

describe("claiming a waiting task", () => {
  it("is held by one claim, survives a reload as claimed, and is taken again when the lease ran out", async () => {
    const open = browser();
    await open().jobs.add(job("a"));
    const first = open();
    expect((await first.jobs.claim!("a", NOW, 1000))?.claimedAt).toBe(NOW);
    expect(await open().jobs.claim!("a", NOW + 10, 1000)).toBeUndefined(); // another tab, same database
    expect((await open().jobs.all())[0]?.claimedAt).toBe(NOW);
    expect((await open().jobs.claim!("a", NOW + 1001, 1000))?.claimedAt).toBe(NOW + 1001);
  });

  it("a released task keeps its failure count and can be claimed again; a removed one cannot", async () => {
    const open = browser();
    const store = open();
    await store.jobs.add(job("a"));
    await store.jobs.claim!("a", NOW, 1000);
    await store.jobs.release!("a", 2);
    const [row] = await open().jobs.all();
    expect(row?.attempts).toBe(2);
    expect(row?.claimedAt).toBeUndefined();
    await store.jobs.remove("a");
    expect(await store.jobs.claim!("a", NOW + 5, 1000)).toBeUndefined();
    await store.jobs.release!("a", 3); // gone: nothing comes back
    expect(await open().jobs.all()).toEqual([]);
  });
});
