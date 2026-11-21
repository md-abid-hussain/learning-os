import { useSyncExternalStore } from "react";
import {
  createKernel,
  type DeviceState,
  type DoneResult,
  type Env,
  type JobQueue,
  type Kernel,
  type QueuedJob,
  type Task,
  type Trace,
} from "@learning-os/kernel";
import { getCreditsAI, getServices } from "../firebase";
import { announce } from "../lib/live";
import { isPhoneDevice } from "../lib/platform";
import { createFirebaseAdapter, type FirebaseAdapter } from "./firebaseAdapter";
import { currentModels, loadRemoteSettings } from "./remoteSettings";
import { currentStarts } from "./startSwitches";
import { addSample, isSample, loadSamples, saveSamples, shouldWarmUp, speedOf, typicalFirstWordMs } from "./deviceSpeed";
import { clearMeter, recordTrace } from "./shareMeter";
import { clearPolicyState, kernelPolicy } from "../workspace/policyStore";
import { deleteKernelStore, openKernelStore, type KernelStore } from "./kernelStore";
import { createTabQueue, partitionRestored } from "./queueOwnership";

/**
 * Waiting tasks and traces live in a database of this person's own (`learning-os-kernel-<uid>`), so nobody who signs in
 * on a shared device can read, restore or run what someone else left, even after a tab closed without signing out.
 * Null while nobody is signed in.
 */
let kernelStore: KernelStore | null = null;
let owner: string | null = null;
/** Who was signed in before the last change, so a sign-out can delete that person's database. */
let previousOwner: string | null = null;
/** Counts sign-ins and sign-outs, so a restore that was already reading when the person changed can tell and stop. */
let epoch = 0;

export function getKernelStore(): KernelStore | null {
  return kernelStore;
}

export type DeviceStatus = "checking" | "unsupported" | "downloadable" | "downloading" | "ready";
export type SyncState = "synced" | "syncing" | "attention";

/** One cloud task waiting on this device. The Kernel's queue holds the work; this is what the UI shows of it. */
export interface QueueItem {
  id: string;
  title: string;
  /** "<source app> · added <time>" */
  meta: string;
  status: "waiting" | "running" | "attention";
  queuedAt: number;
}

export interface RuntimeState {
  device: DeviceStatus;
  /** Why the last download did not finish, when it did not. Cleared by the next attempt. */
  deviceError: "space" | "stopped" | null;
  downloadProgress: number;
  deviceSpeed: Env["deviceSpeed"];
  /** Typical time to first word of on-device answers, from warm runs; null before any. */
  firstWordMs: number | null;
  online: boolean;
  sync: SyncState;
  queued: number;
  queue: QueueItem[];
  traces: Trace[];
}

/** While a run is unmetered (the Hybrid Lab), its traces are listed but not counted in the share meter. */
let unmetered = 0;
export async function runUnmetered<T>(work: () => Promise<T>): Promise<T> {
  unmetered += 1;
  try {
    return await work();
  } finally {
    unmetered -= 1;
  }
}

let speedSamples = loadSamples();
/** True once the model has answered in this page load (the warm-up or a real run). Earlier runs may be cold starts. */
let deviceWarm = false;

let state: RuntimeState = {
  device: "checking",
  deviceError: null,
  downloadProgress: 0,
  deviceSpeed: speedOf(speedSamples),
  firstWordMs: typicalFirstWordMs(speedSamples),
  online: navigator.onLine,
  sync: "synced",
  queued: 0,
  queue: [],
  traces: [],
};
const listeners = new Set<() => void>();
function set(patch: Partial<RuntimeState>) {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

export function useRuntime(): RuntimeState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}

/** Sync is reported by whatever flushes local events to the account; until that exists it stays "synced". */
export function setSyncState(sync: SyncState) {
  set({ sync });
}

const toKernelDevice = (status: DeviceStatus): DeviceState =>
  // A phone runs the phone web app with no on-device model, whatever the browser reports.
  isPhoneDevice ? "unavailable" : status === "ready" ? "ready" : status === "downloading" ? "downloading" : "unavailable";

/** What the Kernel sees: the workspace's policy (device-only, the advisory daily cloud limit), read live on every call. */
function currentEnv(): Env {
  return {
    platform: "web",
    online: state.online,
    device: toKernelDevice(state.device),
    deviceSpeed: state.deviceSpeed,
    ...kernelPolicy(),
    // This browser's switches over Remote Config's over the policy table, already checked against the hard limits.
    starts: currentStarts(),
  };
}

// --- Waiting tasks ---------------------------------------------------------------------------

const jobs = new Map<string, QueuedJob>();
let draining = false;

function describe(task: Task): { title: string; source: string } {
  const text = task.parts.find((part) => part.type === "text");
  const snippet = text?.type === "text" ? text.text.trim().replace(/\s+/g, " ").slice(0, 48) : "";
  switch (task.kind) {
    case "solve":
      return { title: `Worked solution: ${snippet}`, source: "Snap & Solve" };
    case "grade":
      return { title: "Cloud check of your answer", source: "Practice" };
    case "research":
      return { title: `Research: ${snippet}`, source: "Research" };
    case "probe":
      return { title: `Kernel lab: ${snippet}`, source: "Kernel lab" };
    default:
      return { title: snippet || "Cloud task", source: "Study" };
  }
}

const clock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

function syncQueue() {
  const all = [...jobs.values()].sort((a, b) => a.queuedAt - b.queuedAt);
  const queue = all.map<QueueItem>((job, index) => {
    const { title, source } = describe(job.task);
    return {
      id: job.id,
      title,
      meta: `${source} · added ${clock.format(job.queuedAt).toLowerCase()}`,
      status: draining && index === 0 ? "running" : "waiting",
      queuedAt: job.queuedAt,
    };
  });
  const before = state.queued;
  set({ queue, queued: queue.length });
  if (queue.length > before) announce(`${queue.length} ${queue.length === 1 ? "task" : "tasks"} waiting`);
}

/** This tab's id. Each tab holds a Web Lock named after it for as long as it is open, which is how another tab sees it is still there. */
const TAB_ID = crypto.randomUUID();
const TAB_LOCK = "learning-os-tab-";
if (typeof navigator !== "undefined" && navigator.locks) {
  void navigator.locks.request(`${TAB_LOCK}${TAB_ID}`, () => new Promise<void>(() => undefined)).catch(() => undefined);
}

/** Open tabs other than this one (by id), or null when the browser cannot say. */
async function otherOpenTabs(): Promise<Set<string> | null> {
  if (typeof navigator === "undefined" || !navigator.locks?.query) return null;
  try {
    const { held = [] } = await navigator.locks.query();
    return new Set(held.map((lock) => lock.name ?? "").filter((name) => name.startsWith(TAB_LOCK)).map((name) => name.slice(TAB_LOCK.length)));
  } catch {
    return null;
  }
}

const queue: JobQueue = createTabQueue({ tabId: TAB_ID, store: () => kernelStore, changed: syncQueue, jobs });

type JobDoneListener = (job: QueuedJob, result: DoneResult) => void;
const jobDoneListeners = new Set<JobDoneListener>();

/** A screen that queued a task hears here when it has run after the connection came back. Returns the way to stop listening. */
export function onQueuedJobDone(listener: JobDoneListener): () => void {
  jobDoneListeners.add(listener);
  return () => void jobDoneListeners.delete(listener);
}

/** Cancel a waiting task: it never runs and nothing is sent to the cloud for it. */
export async function cancelQueued(id: string): Promise<void> {
  const item = state.queue.find((entry) => entry.id === id);
  await queue.remove(id);
  if (item) announce(`Cancelled: ${item.title}`);
}

// --- The Kernel ------------------------------------------------------------------------------

let adapter: FirebaseAdapter | null = null;
let kernel: Kernel | null = null;

/** The app's one Kernel. Null until Firebase is configured. */
export function getKernel(): Kernel | null {
  if (kernel) return kernel;
  const services = getServices();
  if (!services) return null;
  adapter = createFirebaseAdapter(services.ai, currentModels, { creditsAi: getCreditsAI() ?? undefined });
  // Remote Config (model names, start switches) loads in the background; until it does, the code defaults apply.
  void loadRemoteSettings();
  kernel = createKernel({
    adapter,
    env: currentEnv,
    queue,
    onJobDone: (job, result) => {
      for (const listener of [...jobDoneListeners]) listener(job, result);
    },
    onTrace: (trace) => {
      if (trace.kind === "warmup") {
        // The warm-up is not an answer: it is not counted, listed, or timed. It only marks the model as loaded.
        if (trace.target === "device") deviceWarm = true;
        return;
      }
      if (unmetered === 0) recordTrace(trace);
      void kernelStore?.addTrace(trace, unmetered === 0);
      const patch: Partial<RuntimeState> = { traces: [trace, ...state.traces].slice(0, 50) };
      // Speed comes from warm runs only: the first run after a page load may be a cold start.
      if (isSample(trace, deviceWarm)) {
        speedSamples = addSample(speedSamples, trace.firstChunkMs);
        saveSamples(speedSamples);
        patch.deviceSpeed = speedOf(speedSamples);
        patch.firstWordMs = typicalFirstWordMs(speedSamples);
      }
      if (trace.target === "device") deviceWarm = true;
      set(patch);
    },
  });
  return kernel;
}

/**
 * After a restart: bring back the tasks that were waiting and the recent traces, then run the waiting tasks if the
 * connection is up. Tasks queued in this page load before the restore finished are kept as they are.
 */
async function restoreFromDevice(): Promise<void> {
  const store = kernelStore;
  const mine = epoch;
  if (!store) return;
  const [waiting, past] = await Promise.all([store.jobs.all(), store.traces(50)]);
  // Someone else signed in, or this person signed out, while this was reading: none of it is theirs to see.
  if (mine !== epoch) return;
  // Questions from Snap & Solve are answered into a screen that no longer exists: running them would spend a cloud call
  // nobody receives, so they are dropped. A task another open tab is still waiting on is left to that tab.
  const open = await otherOpenTabs();
  if (mine !== epoch) return;
  const { adopt, drop } = partitionRestored(waiting, TAB_ID, (origin) => open?.has(origin) ?? true);
  for (const job of adopt) if (!jobs.has(job.id)) jobs.set(job.id, job);
  for (const job of drop) await store.jobs.remove(job.id);
  if (drop.length > 0) announce(`${drop.length} Snap & Solve ${drop.length === 1 ? "question" : "questions"} from before the restart ${drop.length === 1 ? "was" : "were"} dropped. Ask again to get the answer.`);
  const seen = new Set(state.traces.map((trace) => trace.taskId));
  const restored = past.filter((trace) => !seen.has(trace.taskId));
  set({ traces: [...state.traces, ...restored].sort((a, b) => b.startedAt - a.startedAt).slice(0, 50) });
  syncQueue();
  if (state.online) void drainQueue();
}

/** Which project and model each cloud class uses right now. Null until Firebase is configured. */
export function getModelRoutes() {
  getKernel();
  return adapter?.routes() ?? null;
}

type Availability = "available" | "downloadable" | "downloading" | "unavailable";
interface LanguageModelGlobal {
  availability(options?: object): Promise<Availability>;
}

/**
 * Read-only status check of Chrome's built-in model. Inference itself always goes through
 * Firebase AI Logic; this only tells the UI whether the device can tutor locally.
 */
export async function refreshDeviceStatus(): Promise<void> {
  if (isPhoneDevice) return set({ device: "unsupported" });
  const api = (globalThis as { LanguageModel?: LanguageModelGlobal }).LanguageModel;
  if (!api) return set({ device: "unsupported" });
  try {
    const availability = await api.availability({ expectedOutputs: [{ type: "text", languages: ["en"] }] });
    set({
      device:
        availability === "available" ? "ready" : availability === "downloading" ? "downloading" : availability === "downloadable" ? "downloadable" : "unsupported",
    });
    if (availability === "available") scheduleWarmUp();
  } catch {
    set({ device: "unsupported" });
  }
}

// --- Warm-up ---------------------------------------------------------------------------------

let warmUpScheduled = false;

/**
 * Once per page load, when the model is already on this device and the page is idle, run one tiny on-device task so the
 * first real answer is not a cold start. It goes through the Kernel as device-only, so it can never use the cloud and,
 * when the model is not ready, is rejected rather than starting a download. It uses its own model instance, so a real
 * request never waits behind it.
 */
export function scheduleWarmUp(): void {
  if (!shouldWarmUp({ device: state.device, isPhone: isPhoneDevice, alreadyScheduled: warmUpScheduled, kernelReady: getKernel() !== null })) return;
  warmUpScheduled = true;
  const go = () => void warmUp();
  if ("requestIdleCallback" in globalThis) requestIdleCallback(go, { timeout: 10_000 });
  else setTimeout(go, 3_000);
}

async function warmUp(): Promise<void> {
  const k = getKernel();
  if (!k || state.device !== "ready") {
    warmUpScheduled = false;
    return;
  }
  try {
    await k.run({
      kind: "warmup",
      parts: [{ type: "text", text: "Reply with the word ready." }],
      privacy: "device-only",
    });
  } catch {
    // Not ready after all, or the run failed: nothing to warm, and the next status check may try again.
    warmUpScheduled = false;
  }
}

/** Below this much free quota the on-device model (a few gigabytes) cannot be stored. */
const MODEL_SPACE_NEEDED_BYTES = 3 * 1024 ** 3;

async function lackedSpace(): Promise<boolean> {
  try {
    const { quota, usage } = await navigator.storage.estimate();
    return quota !== undefined && usage !== undefined && quota - usage < MODEL_SPACE_NEEDED_BYTES;
  } catch {
    return false;
  }
}

/** Start or resume the on-device model download. Call from a click: Chrome requires a user gesture. */
export async function prepareDevice(): Promise<void> {
  getKernel();
  if (!adapter) return;
  let lastStep = 0;
  set({ device: "downloading", deviceError: null, downloadProgress: 0 });
  try {
    await adapter.prepareDevice((fraction) => {
      set({ downloadProgress: fraction });
      // Announce at 25% steps, not on every percent.
      const step = Math.floor(fraction * 4);
      if (step > lastStep && step < 4) announce(`Getting this device ready: ${step * 25}%`);
      lastStep = Math.max(lastStep, step);
    });
    set({ device: "ready", downloadProgress: 1 });
    announce("Offline tutoring is ready");
    scheduleWarmUp();
  } catch {
    set({ deviceError: (await lackedSpace()) ? "space" : "stopped" });
    await refreshDeviceStatus();
  }
}

/**
 * Tell the runtime who is signed in (null: nobody). It opens that person's store and restores what they left waiting;
 * anything held for the previous person is dropped from memory first. The database of the previous person is not read.
 */
export function setSessionOwner(uid: string | null): void {
  if (uid === owner) return;
  epoch += 1;
  previousOwner = owner ?? previousOwner;
  owner = uid;
  kernelStore?.close();
  kernelStore = null;
  jobs.clear();
  set({ traces: [], queue: [], queued: 0 });
  if (!uid) return;
  kernelStore = openKernelStore(`learning-os-kernel-${uid}`);
  void restoreFromDevice();
}

/** Sign-out on a shared device: nothing one person queued or traced may carry over to the next. */
/** Waiting recordings, their transcripts and unsent teach-back explanations belong to the person, so none is left for the next one on this device. */
function clearPersonalDrafts(): void {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith("learningOs.dictation.v1.") || key.startsWith("learningOs.teachback.v1.") || key.startsWith("learningOs.ink.v1.teachback.")) localStorage.removeItem(key);
    }
  } catch {
    // Storage blocked: there is nothing kept to clear.
  }
}

export function clearSessionState(leavingUid?: string): void {
  jobs.clear();
  const leaving = leavingUid ?? owner ?? previousOwner;
  setSessionOwner(null);
  if (leaving) void deleteKernelStore(`learning-os-kernel-${leaving}`);
  clearMeter();
  clearPolicyState();
  clearPersonalDrafts();
  // How fast this device is belongs to the device, not the person, so the speed stays.
  set({ traces: [], queue: [], queued: 0 });
}

export function refreshQueue(): void {
  syncQueue();
}

async function drainQueue() {
  const k = getKernel();
  if (!k) return;
  if (jobs.size === 0 && !(await queue.all()).length) return; // another tab may have queued something since this one loaded
  const mine = epoch;
  const lockOwner = owner ?? "";
  draining = true;
  syncQueue();
  try {
    // Tabs take turns: the one that holds the lock runs what is waiting, then the next. Each re-reads the stored queue per task.
    if (typeof navigator !== "undefined" && navigator.locks) await navigator.locks.request(`learning-os-queue-${lockOwner}`, async () => {
        if (mine !== epoch) return 0; // the person changed while this waited for the lock
        return k.drain();
      });
    else await k.drain();
  } catch {
    // A failed run leaves its job queued; the next reconnect tries again. It must not become an unhandled rejection.
  } finally {
    draining = false;
    syncQueue();
  }
}

addEventListener("online", () => {
  set({ online: true });
  announce("You're back online.");
  void drainQueue();
});
addEventListener("offline", () => {
  set({ online: false });
  announce(
    isPhoneDevice
      ? "You're offline. Reading, cards and multiple-choice practice still work."
      : "You're offline. On-device tutoring still works.",
  );
});

/**
 * "Try to reconnect": the browser only fires `online` when its own state changes, so ask the network directly.
 * Resolves with whether the app could reach its own server.
 */
export async function checkConnection(): Promise<boolean> {
  try {
    await fetch(`${location.origin}/icon.svg`, { cache: "no-store", method: "HEAD" });
    if (!state.online) {
      set({ online: true });
      announce("You're back online.");
      void drainQueue();
    }
    return true;
  } catch {
    return false;
  }
}

// Development only: lets a developer (or a browser test) put the runtime in any state to see every screen state.
// `__learningOs.set({ device: "downloadable" })`. Removed from production builds.
if (import.meta.env.DEV) {
  (globalThis as Record<string, unknown>).__learningOs = { set, syncQueue, jobs };
}
