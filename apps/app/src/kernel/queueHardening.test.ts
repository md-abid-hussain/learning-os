import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { createKernel, type Env, type ModelAdapter, type QueuedJob, type Task } from "@learning-os/kernel";
import { describe, expect, it } from "vitest";
import { MEDIA_JOB_MAX_AGE_MS, openKernelStore } from "./kernelStore";
import { createTabQueue } from "./queueOwnership";
import { meterFromTraces } from "./shareMeter";

const NOW = Date.UTC(2026, 10, 21, 12);
const offline: Env = { platform: "web", online: false, device: "unavailable", deviceSpeed: "unknown", policyDeviceOnly: false, cloudBudgetExhausted: false };
const online: Env = { ...offline, online: true };
const text = (t: string): Task => ({ kind: "research", needs: ["pdf"], parts: [{ type: "text", text: t }] });

function world() {
  const factory = new IDBFactory();
  const open = (name = "kernel") => openKernelStore(name, { indexedDB: factory, IDBKeyRange }, () => NOW);
  const calls: string[] = [];
  const delivered: string[] = [];
  let reply: () => Promise<string> = async () => "answer";
  const adapter: ModelAdapter = {
    generate: async (req) => {
      calls.push(req.parts[0]?.type === "text" ? req.parts[0].text : "");
      return { text: await reply(), source: "cloud" };
    },
  };
  const tab = (tabId: string, env: Env, extra: { gone?: (t: string) => Promise<boolean>; store?: ReturnType<typeof open> } = {}) => {
    const store = extra.store ?? open();
    const jobs = new Map<string, QueuedJob>();
    const queue = createTabQueue({ tabId, store: () => store, changed: () => undefined, jobs, holderGone: extra.gone });
    let n = 0;
    const kernel = createKernel({ adapter, env: () => env, queue, now: () => NOW, newId: () => `${tabId}-${++n}`, claimant: tabId, onJobDone: (j) => void delivered.push(j.id), limits: { buckets: false, retry: false } });
    return { kernel, store, queue };
  };
  return { open, tab, calls, delivered, setReply: (r: typeof reply) => void (reply = r) };
}

describe("a claim left by a tab that is gone", () => {
  it("is taken back at once, without waiting for the lease", async () => {
    const w = world();
    const a = w.tab("a", offline);
    await a.kernel.run(text("q"));
    const [row] = await a.store.jobs.all();
    await a.store.jobs.add({ ...row!, claimedAt: NOW, claimedBy: "dead-tab" });
    const b = w.tab("b", online, { gone: async (t) => t === "dead-tab" });
    expect(await b.kernel.drain()).toBe(1);
    expect(w.calls).toEqual(["q"]);
  });

  it("is respected while its tab is still open", async () => {
    const w = world();
    const a = w.tab("a", offline);
    await a.kernel.run(text("q"));
    const [row] = await a.store.jobs.all();
    await a.store.jobs.add({ ...row!, claimedAt: NOW, claimedBy: "live-tab" });
    const b = w.tab("b", online, { gone: async () => false });
    expect(await b.kernel.drain()).toBe(0);
    expect(w.calls).toEqual([]);
  });
});

describe("a restart between the run and the remove", () => {
  it("delivers once at most: the answer goes to a screen only after the job is gone from the device", async () => {
    const w = world();
    const a = w.tab("a", offline);
    await a.kernel.run(text("q"));
    const crashing = w.tab("a", online);
    const original = crashing.store.jobs.remove;
    crashing.store.jobs.remove = async () => {
      throw new Error("tab closed");
    };
    await expect(crashing.kernel.drain()).rejects.toThrow("tab closed");
    expect(w.delivered).toEqual([]); // not delivered before it was removed
    crashing.store.jobs.remove = original;
    // The restarted tab: the claim lease still holds the job, so it is not run twice at once.
    const later = w.tab("a2", online);
    expect(await later.kernel.drain()).toBe(0);
    expect(w.delivered).toEqual([]);
  });
});

describe("kept on this device", () => {
  it("is false for a task whose write to the device failed", async () => {
    const w = world();
    const store = w.open();
    expect(store.isKept("x")).toBe(true);
    const broken = openKernelStore("broken", { indexedDB: undefined as never });
    await broken.jobs.add({ id: "m", queuedAt: NOW, task: text("q") });
    expect(broken.isKept("m")).toBe(false);
  });
});

describe("photos and files are kept for a day", () => {
  it("drops a task holding an image after a day, and keeps a text task", async () => {
    const w = world();
    const store = w.open();
    const image: Task = { kind: "solve", parts: [{ type: "image", mimeType: "image/png", base64: "AAAA" }] };
    await store.jobs.add({ id: "pic", queuedAt: NOW - MEDIA_JOB_MAX_AGE_MS - 1, task: image });
    await store.jobs.add({ id: "txt", queuedAt: NOW - MEDIA_JOB_MAX_AGE_MS - 1, task: text("q") });
    await store.jobs.add({ id: "fresh", queuedAt: NOW - 1000, task: image });
    expect((await store.jobs.all()).map((j) => j.id).sort()).toEqual(["fresh", "txt"]);
  });
});

describe("the share meter after a restart", () => {
  const trace = (startedAt: number, target: "device" | "cloud", metered = true) => ({ startedAt, target, kind: "explain" as const, fellBack: false, reason: "local-model-ready" as const, metered });
  it("is rebuilt from the stored traces, leaving out unmetered runs", () => {
    const meter = meterFromTraces([trace(NOW, "device"), trace(NOW + 1, "cloud"), trace(NOW + 2, "cloud", false)]);
    const day = Object.values(meter)[0]!;
    expect(day.device).toBe(1);
    expect(day.cloud).toBe(1);
  });
  it("is empty for no traces", () => {
    expect(meterFromTraces([])).toEqual({});
  });
});

describe("a result from another tab", () => {
  it("is delivered in the tab that ran it only; the tab that queued it sees the task leave its queue and never runs it", async () => {
    const w = world();
    const a = w.tab("a", offline);
    await a.kernel.run(text("q"));
    const b = w.tab("b", online);
    expect(await b.kernel.drain()).toBe(1);
    expect(w.delivered).toEqual(["a-1"]); // delivered once, by the tab that ran it
    expect(await a.queue.all()).toEqual([]);
    expect(await a.kernel.drain()).toBe(0);
    expect(w.calls).toEqual(["q"]);
  });
});
