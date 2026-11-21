import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import fc from "fast-check";
import { createKernel, type Env, type ModelAdapter, type QueuedJob, type Task } from "@learning-os/kernel";
import { describe, expect, it } from "vitest";
import { openKernelStore } from "./kernelStore";
import { createTabQueue, isScreenBound, partitionRestored, runnableBy } from "./queueOwnership";

const NOW = Date.UTC(2026, 10, 21, 12);
const KINDS = ["solve", "hint", "research", "grade", "probe", "explain"] as const;
const task = (kind: Task["kind"]): Task => ({ kind, parts: [{ type: "text", text: `q ${kind}` }] });
const job = (id: string, kind: Task["kind"], origin?: string): QueuedJob => ({ id, queuedAt: NOW, task: task(kind), ...(origin ? { origin } : {}) });

describe("partitionRestored (property)", () => {
  const jobArb = fc.record({
    id: fc.uuid(),
    kind: fc.constantFrom(...KINDS),
    origin: fc.option(fc.constantFrom("tab-1", "tab-2", "tab-3"), { nil: undefined }),
  });
  it("never runs a screen-bound task of a tab that is gone, never drops anything else, and keeps every row in exactly one place", () => {
    fc.assert(
      fc.property(fc.array(jobArb, { maxLength: 20 }), fc.subarray(["tab-1", "tab-2", "tab-3"]), (rows, openTabs) => {
        const jobs = rows.map((r, i) => job(`${r.id}-${i}`, r.kind, r.origin));
        const { adopt, drop } = partitionRestored(jobs, "tab-1", (o) => openTabs.includes(o));
        for (const j of drop) {
          expect(isScreenBound(j)).toBe(true);
          expect(j.origin === undefined || (j.origin !== "tab-1" && !openTabs.includes(j.origin))).toBe(true);
        }
        for (const j of adopt) expect(runnableBy(j, "tab-1")).toBe(true);
        const adopted = new Set(adopt.map((j) => j.id));
        const dropped = new Set(drop.map((j) => j.id));
        for (const j of jobs) expect(adopted.has(j.id) && dropped.has(j.id)).toBe(false);
        // Everything not adopted or dropped is a live other tab's screen-bound task.
        for (const j of jobs) {
          if (!adopted.has(j.id) && !dropped.has(j.id)) {
            expect(isScreenBound(j) && j.origin !== undefined && openTabs.includes(j.origin) && j.origin !== "tab-1").toBe(true);
          }
        }
      }),
    );
  });
});

describe("two tabs sharing one device database", () => {
  const offline: Env = { platform: "web", online: false, device: "unavailable", deviceSpeed: "unknown", policyDeviceOnly: false, cloudBudgetExhausted: false };
  const online: Env = { ...offline, online: true };

  function setup() {
    const factory = new IDBFactory();
    const openStore = () => openKernelStore("kernel", { indexedDB: factory, IDBKeyRange }, () => NOW);
    const calls: string[] = [];
    const adapter: ModelAdapter = {
      generate: async (req) => {
        calls.push(req.parts[0]?.type === "text" ? req.parts[0].text : "");
        return { text: "answer", source: "cloud" };
      },
    };
    const tab = (tabId: string, env: Env) => {
      const store = openStore();
      const jobs = new Map<string, QueuedJob>();
      const queue = createTabQueue({ tabId, store: () => store, changed: () => undefined, jobs });
      let n = 0;
      const kernel = createKernel({ adapter, env: () => env, queue, now: () => NOW, newId: () => `${tabId}-job-${++n}` });
      return { kernel, jobs, store };
    };
    return { tab, calls };
  }

  it("runs a task queued in one tab once, even when both tabs drain", async () => {
    const { tab, calls } = setup();
    const a = tab("a", offline);
    await a.kernel.run(task("research"));
    const b = tab("b", online);
    const a2 = tab("a", online); // the same tab, back online
    await b.kernel.queued(); // b learns of the job from the shared store
    // The app runs drains one after another under a Web Lock; each re-reads the stored queue before every task.
    await b.kernel.drain();
    await a2.kernel.drain();
    await b.kernel.drain();
    expect(calls).toEqual(["q research"]);
  });

  it("a tab does not run another tab's Snap & Solve task, and the owner still can", async () => {
    const { tab, calls } = setup();
    const a = tab("a", offline);
    await a.kernel.run(task("solve"));
    const b = tab("b", online);
    expect(await b.kernel.drain()).toBe(0);
    expect(calls).toEqual([]);
    const aOnline = createKernel({
      adapter: { generate: async () => ({ text: "x", source: "cloud" }) },
      env: () => online,
      queue: createTabQueue({ tabId: "a", store: () => a.store, changed: () => undefined, jobs: a.jobs }),
      now: () => NOW,
    });
    expect(await aOnline.drain()).toBe(1);
  });

  it("a task another tab cancelled is not run by a tab that had adopted it", async () => {
    const { tab, calls } = setup();
    const a = tab("a", offline);
    const queued = await a.kernel.run(task("research"));
    const b = tab("b", online);
    expect(await b.kernel.queued()).toBe(1); // b adopted it
    if (queued.status !== "queued") throw new Error("expected queued");
    await a.kernel.cancel(queued.jobId);
    expect(await b.kernel.drain()).toBe(0);
    expect(calls).toEqual([]);
  });

  it("a live tab does not re-run its own task after another tab ran it", async () => {
    const { tab, calls } = setup();
    const a = tab("a", offline);
    await a.kernel.run(task("research")); // stays in a's memory and in the store
    const b = tab("b", online);
    expect(await b.kernel.queued()).toBe(1);
    await b.kernel.drain(); // b runs it and removes it from the store
    const aOnline = createKernel({
      adapter: { generate: async () => ((calls.push("a ran it"), { text: "x", source: "cloud" as const })) },
      env: () => online,
      queue: createTabQueue({ tabId: "a", store: () => a.store, changed: () => undefined, jobs: a.jobs }),
      now: () => NOW,
    });
    expect(await aOnline.drain()).toBe(0);
    expect(calls).toEqual(["q research"]);
  });

  it("a task one tab queued and another cancelled is not run by the tab that queued it", async () => {
    const { tab, calls } = setup();
    const a = tab("a", offline);
    const queued = await a.kernel.run(task("research"));
    const b = tab("b", online);
    await b.kernel.queued();
    if (queued.status !== "queued") throw new Error("expected queued");
    await b.kernel.cancel(queued.jobId);
    const aOnline = createKernel({
      adapter: { generate: async () => ((calls.push("a ran it"), { text: "x", source: "cloud" as const })) },
      env: () => online,
      queue: createTabQueue({ tabId: "a", store: () => a.store, changed: () => undefined, jobs: a.jobs }),
      now: () => NOW,
    });
    expect(await aOnline.drain()).toBe(0);
    expect(calls).toEqual([]);
  });
});
