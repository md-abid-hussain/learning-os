import { IDBFactory } from "fake-indexeddb";
import type { ModelAdapter } from "@learning-os/kernel";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The app's drain end to end: the real runtime (Kernel, per-person store, tab queue, Web Lock request) with only the cloud
 * adapter and the lock manager faked. Covers a reconnect, two tabs' worth of events, a sign-out and a person switch mid-drain.
 */

const hooks = vi.hoisted(() => ({ reply: null as null | (() => Promise<string>), calls: [] as string[], lockNames: [] as string[], openTabs: [] as string[], held: new Map<string, Promise<unknown>>() }));

vi.mock("@/auth/firebase", () => ({ getServices: () => ({ ai: {} }), getCreditsAI: () => null, quotaRouteAll: false }));
vi.mock("./remoteSettings", () => ({ currentModels: () => ({}), currentPacing: () => ({ maxConcurrent: 3, perMinute: 600 }), loadRemoteSettings: async () => undefined }));
vi.mock("./firebaseAdapter", () => ({
  DEFAULT_MODELS: {},
  createFirebaseAdapter: (): ModelAdapter & { routes: () => Record<string, never>; prepareDevice: () => Promise<void> } => ({
    routes: () => ({}),
    prepareDevice: async () => undefined,
    generate: async (req) => {
      hooks.calls.push(req.parts[0]?.type === "text" ? req.parts[0].text : "");
      return { text: (await hooks.reply?.()) ?? "answer", source: "cloud" };
    },
  }),
}));

/** A Web Locks manager in one page: requests for a name run one after another, and the name is recorded. */
function installLocks() {
  const tails = new Map<string, Promise<unknown>>();
  const locks = {
    request: async (name: string, a: unknown, b?: unknown) => {
      const cb = (typeof a === "function" ? a : b) as () => Promise<unknown>;
      hooks.lockNames.push(name);
      if (name.startsWith("learning-os-tab-")) return new Promise(() => undefined); // a tab's own marker lock is held for ever
      const run = (tails.get(name) ?? Promise.resolve()).then(() => cb());
      tails.set(name, run.catch(() => undefined));
      return run;
    },
    query: async () => ({ held: hooks.openTabs.map((id) => ({ name: `learning-os-tab-${id}` })), pending: [] }),
  };
  Object.defineProperty(navigator, "locks", { value: locks, configurable: true });
}

const text = (t: string) => ({ kind: "research" as const, needs: ["pdf" as const], parts: [{ type: "text" as const, text: t }] });
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));

async function load() {
  vi.resetModules();
  (globalThis as { indexedDB: unknown }).indexedDB = new IDBFactory();
  installLocks();
  return import("./runtime");
}

beforeEach(() => {
  hooks.reply = null;
  hooks.calls = [];
  hooks.lockNames = [];
  hooks.openTabs = [];
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("drainQueue through the real runtime", () => {
  it("runs a task queued offline once when the connection returns, under this person's lock, and tells the screen", async () => {
    const rt = await load();
    rt.setSessionOwner("alice");
    const done: string[] = [];
    rt.onQueuedJobDone((job) => void done.push(job.id));
    dispatchEvent(new Event("offline"));
    const result = await rt.getKernel()!.run(text("q1"));
    expect(result.status).toBe("queued");
    dispatchEvent(new Event("online"));
    dispatchEvent(new Event("online")); // a reconnect event that fires twice
    await vi.waitFor(() => expect(done).toHaveLength(1));
    await tick(60); // the second reconnect event must not run it again
    expect(hooks.calls).toEqual(["q1"]);
    expect(done).toHaveLength(1);
    expect(hooks.lockNames).toContain("learning-os-queue-alice");
    expect(rt.getRuntimeState().queued).toBe(0);
  });

  it("a person switch during the drain delivers nothing to the next person and leaves their queue alone", async () => {
    const rt = await load();
    rt.setSessionOwner("alice");
    const done: string[] = [];
    rt.onQueuedJobDone((job) => void done.push(job.id));
    dispatchEvent(new Event("offline"));
    await rt.getKernel()!.run(text("alice's task"));
    let release: () => void = () => undefined;
    hooks.reply = () => new Promise<string>((r) => (release = () => r("late")));
    dispatchEvent(new Event("online"));
    await vi.waitFor(() => expect(hooks.calls).toEqual(["alice's task"])); // in flight
    rt.setSessionOwner("bob");
    release();
    await tick(60);
    expect(done).toEqual([]);
    expect(rt.getRuntimeState().queue).toEqual([]);
    expect(rt.getRuntimeState().traces).toEqual([]);
  });

  it("a sign-out during the drain delivers nothing and wipes the queue", async () => {
    const rt = await load();
    rt.setSessionOwner("alice");
    const done: string[] = [];
    rt.onQueuedJobDone((job) => void done.push(job.id));
    dispatchEvent(new Event("offline"));
    await rt.getKernel()!.run(text("alice's task"));
    let release: () => void = () => undefined;
    hooks.reply = () => new Promise<string>((r) => (release = () => r("late")));
    dispatchEvent(new Event("online"));
    await vi.waitFor(() => expect(hooks.calls).toEqual(["alice's task"]));
    rt.clearSessionState("alice");
    release();
    await tick(60);
    expect(done).toEqual([]);
    expect(rt.getRuntimeState().queued).toBe(0);
  });

  it("shows a task as running only once this tab holds the lock", async () => {
    const rt = await load();
    rt.setSessionOwner("alice");
    dispatchEvent(new Event("offline"));
    await rt.getKernel()!.run(text("q"));
    // Another tab holds the person's lock: this tab's request waits.
    let free: () => void = () => undefined;
    const other = navigator.locks.request("learning-os-queue-alice", () => new Promise<void>((r) => (free = r)));
    dispatchEvent(new Event("online"));
    await vi.waitFor(() => expect(rt.getRuntimeState().queue.map((i) => i.status)).toEqual(["waiting"]));
    expect(hooks.calls).toEqual([]);
    free();
    await other;
    await vi.waitFor(() => expect(hooks.calls).toEqual(["q"]));
  });

  it("a drain started for one person is not handed to the next: the next person's tasks run", async () => {
    const rt = await load();
    rt.setSessionOwner("alice");
    dispatchEvent(new Event("offline"));
    await rt.getKernel()!.run(text("a"));
    let release: () => void = () => undefined;
    hooks.reply = () => new Promise<string>((r) => (release = () => r("x")));
    dispatchEvent(new Event("online"));
    await vi.waitFor(() => expect(hooks.calls).toEqual(["a"]));
    rt.setSessionOwner("bob");
    dispatchEvent(new Event("offline"));
    await rt.getKernel()!.run(text("b"));
    hooks.reply = null;
    dispatchEvent(new Event("online"));
    release();
    await vi.waitFor(() => expect(hooks.calls).toContain("b"));
  });
});

describe("a claim left by another tab, through the real runtime", () => {
  async function claimedBy(rt: Awaited<ReturnType<typeof load>>, holder: string) {
    rt.setSessionOwner("alice");
    dispatchEvent(new Event("offline"));
    await rt.getKernel()!.run(text("q"));
    const store = rt.getKernelStore()!;
    const [row] = await store.jobs.all();
    await store.jobs.add({ ...row!, claimedAt: Date.now(), claimedBy: holder });
  }

  it("is taken back at once when the holder tab is no longer open", async () => {
    const rt = await load();
    await claimedBy(rt, "ghost");
    hooks.openTabs = ["some-other-tab"]; // the ghost holds no tab lock
    dispatchEvent(new Event("online"));
    await tick(80);
    expect(hooks.calls).toEqual(["q"]);
  });

  it("is respected while the holder tab is open", async () => {
    const rt = await load();
    await claimedBy(rt, "live");
    hooks.openTabs = ["live"];
    dispatchEvent(new Event("online"));
    await tick(80);
    expect(hooks.calls).toEqual([]);
  });
});
