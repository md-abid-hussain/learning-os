import { useSyncExternalStore } from "react";
import { displayLocale } from "@/lib/locale";
import {
  createKernel,
  type DeviceState,
  type DoneResult,
  type Env,
  type RoutePref,
  type JobQueue,
  type Kernel,
  type QueuedJob,
  type Task,
  type Trace,
} from "@learning-os/kernel";
import { getCreditsAI, getServices, quotaRouteAll } from "@/auth/firebase";
import { setProjectLookup } from "./routeProject";
import { pinnedTo } from "./otherWay";
import { announce, dismissNotice, notify } from "./live";
import { isPhoneDevice } from "./platform";
import { createFirebaseAdapter, type FirebaseAdapter } from "./firebaseAdapter";
import { currentModels, currentPacing, loadRemoteSettings } from "./remoteSettings";
import { currentPinned, currentStarts } from "./startSwitches";
import { addSample, isSample, loadSamples, saveSamples, shouldWarmUp, speedOf, typicalFirstWordMs } from "./deviceSpeed";
import { clearMeter, cloudRunsToday, rebuildMeter, recordTrace } from "./shareMeter";
import { storage } from "./storage";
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

/**
 * The advisory daily cloud allowance. There is no server to enforce it (Spark plan): the app counts this device's cloud
 * runs and stops sending work to the cloud at the limit, so the route sheet can show "N left today" honestly.
 */
export const DAILY_CLOUD_ALLOWANCE = 200;

const PREF_KEY = "los.routePref";
function readPref(): RoutePref {
  const v = storage.get(PREF_KEY);
  return v === "device" || v === "cloud" ? v : "auto";
}

/** One call in flight, so the route control can animate the beam toward where it is going. */
export interface InflightCall {
  id: string;
  kind: string;
  target: "device" | "cloud";
  startedAt: number;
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
  /** False when the task is held in memory only (the device would not store it): it will not survive closing the tab. */
  kept: boolean;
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
  /** The first on-device answer since the page loaded (the warm-up or a real one), kept apart from the warm median: it includes the model loading. */
  coldStartMs: number | null;
  online: boolean;
  sync: SyncState;
  queued: number;
  queue: QueueItem[];
  traces: Trace[];
  routePref: RoutePref;
  inflight: InflightCall[];
  /** The start-up warm-up of the on-device model is running. */
  warmingUp: boolean;
  /** The model has answered in this page load, so a call is no longer a cold start. */
  deviceWarm: boolean;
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
  coldStartMs: null,
  online: navigator.onLine,
  sync: "synced",
  queued: 0,
  queue: [],
  traces: [],
  routePref: readPref(),
  inflight: [],
  warmingUp: false,
  deviceWarm: false,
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

/** Class policy (Classroom): device-only and the per-learner daily cloud limit of the class being worked on. Set once at start-up by the Classroom feature. */
let policyProvider: (() => { policyDeviceOnly: boolean; cloudBudgetExhausted: boolean }) | null = null;
export function setPolicyProvider(provider: (() => { policyDeviceOnly: boolean; cloudBudgetExhausted: boolean }) | null): void {
  policyProvider = provider;
}

/** Told after every cloud run that counts (not a warm-up, not an unmetered check), so a class can count its own cloud use. */
let cloudRunListener: (() => void) | null = null;
export function setCloudRunListener(listener: (() => void) | null): void {
  cloudRunListener = listener;
}

/**
 * Device-only scope for a background job that was started while a device-only class applied: every task made while the job runs is
 * marked device-only. Jobs can overlap, so the scope is a count; an overlapping personal job is held to device-only too (fails closed).
 */
let deviceOnlyScopes = 0;
export async function withDeviceOnlyScope<T>(on: boolean, work: () => Promise<T>): Promise<T> {
  if (!on) return work();
  deviceOnlyScopes += 1;
  try {
    return await work();
  } finally {
    deviceOnlyScopes -= 1;
  }
}

/** Whether a device-only class policy applies to work started right now. */
export const deviceOnlyNow = (): boolean => deviceOnlyScopes > 0 || (policyProvider?.().policyDeviceOnly ?? false);

/** A task made while a device-only class policy applies is marked device-only, and stays so in the queue. */
export function stampPolicy<T extends Task>(task: T): T {
  return deviceOnlyNow() && task.privacy !== "device-only" ? { ...task, privacy: "device-only" } : task;
}

/** What the Kernel sees: the workspace's policy (device-only, the advisory daily cloud limit), read live on every call. */
function currentEnv(): Env {
  const policy = policyProvider?.();
  return {
    platform: "web",
    online: state.online,
    device: toKernelDevice(state.device),
    deviceSpeed: state.deviceSpeed,
    policyDeviceOnly: (policy?.policyDeviceOnly ?? false) || deviceOnlyScopes > 0,
    cloudBudgetExhausted: cloudRunsToday(Date.now()) >= DAILY_CLOUD_ALLOWANCE || (policy?.cloudBudgetExhausted ?? false),
    routePref: state.routePref,
    // This browser's switches over Remote Config's over the policy table, already checked against the hard limits.
    starts: currentStarts(),
    pinnedToDevice: currentPinned(),
  };
}

// --- Waiting tasks ---------------------------------------------------------------------------

const jobs = new Map<string, QueuedJob>();
/** True only while this tab holds the queue lock and is running jobs (not while it waits for another tab's turn). */
let draining = false;
/** The drain in progress, so a reconnect event that fires twice, or the restore and the event together, share one. */
let drainRun: { epoch: number; promise: Promise<void> } | null = null;

function describe(task: Task): { title: string; source: string } {
  const text = task.parts.find((part) => part.type === "text");
  const snippet = text?.type === "text" ? text.text.trim().replace(/\s+/g, " ").slice(0, 48) : "";
  return { title: snippet || task.kind, source: task.kind };
}

const clock = new Intl.DateTimeFormat(displayLocale(), { hour: "numeric", minute: "2-digit" });

function syncQueue() {
  const all = [...jobs.values()].sort((a, b) => a.queuedAt - b.queuedAt);
  const queue = all.map<QueueItem>((job, index) => {
    const { title, source } = describe(job.task);
    return {
      id: job.id,
      title,
      meta: `${source} · added ${clock.format(job.queuedAt).toLowerCase()}`,
      status: draining && index === 0 ? "running" : "waiting",
      kept: kernelStore?.isKept(job.id) ?? false,
      queuedAt: job.queuedAt,
    };
  });
  const before = state.queued;
  set({ queue, queued: queue.length });
  if (queue.length > before) announce(`${queue.length} ${queue.length === 1 ? "task" : "tasks"} waiting`);
}

/** One toast for the model download, updated as it goes. */
const DEVICE_SETUP_TOAST = "device-setup";

/** This tab's id. Each tab holds a Web Lock named after it for as long as it is open, which is how another tab sees it is still there. */
const TAB_ID = crypto.randomUUID();
const TAB_LOCK = "learning-os-tab-";
if (typeof navigator !== "undefined" && navigator.locks) {
  void navigator.locks.request(`${TAB_LOCK}${TAB_ID}`, () => new Promise<void>(() => undefined)).catch(() => undefined);
}

/** Whether this is the only Learning OS tab open in this browser (null when the browser cannot say). */
export async function onlyThisTab(): Promise<boolean | null> {
  const open = await otherOpenTabs();
  return open === null ? null : [...open].every((id) => id === TAB_ID);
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

const queue: JobQueue = createTabQueue({
  tabId: TAB_ID,
  store: () => kernelStore,
  changed: syncQueue,
  jobs,
  holderGone: async (tab) => {
    const open = await otherOpenTabs();
    return open !== null && !open.has(tab);
  },
});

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
  // Through the Kernel, so a task that is running right now has its call stopped, not only its answer dropped.
  const k = getKernel();
  if (k) await k.cancel(id);
  else await queue.remove(id);
  if (item) notify(`Cancelled: ${item.title}`, { duration: 4_000 });
}

// --- The Kernel ------------------------------------------------------------------------------

let adapter: FirebaseAdapter | null = null;
let kernel: Kernel | null = null;

/** The app's one Kernel. Null until Firebase is configured. */
export function getKernel(): Kernel | null {
  if (kernel) return kernel;
  const services = getServices();
  if (!services) return null;
  adapter = createFirebaseAdapter(services.ai, currentModels, { creditsAi: getCreditsAI() ?? undefined, routeAllToCredits: quotaRouteAll });
  // Remote Config (model names, start switches) loads in the background; until it does, the code defaults apply.
  void loadRemoteSettings();
  const raw = createKernel({
    adapter,
    env: currentEnv,
    pacing: currentPacing,
    queue,
    claimant: TAB_ID,
    onJobFailed: (job) => {
      const { title } = describe(job.task);
      // Work that was asked for and did not happen: said where it can be seen, and what that means.
      notify(`Gave up on a waiting task after several tries: ${title}. It did not run, so there is no answer for it. Ask again to try once more.`);
    },
    onJobDone: (job, result) => {
      for (const listener of [...jobDoneListeners]) listener(job, result);
    },
    onTrace: (trace) => {
      if (trace.kind === "warmup") {
        // The warm-up is not an answer: it is not counted, listed, or timed. It only marks the model as loaded.
        if (trace.target === "device") {
          if (!deviceWarm && state.coldStartMs === null) set({ coldStartMs: trace.firstChunkMs ?? trace.latencyMs });
          deviceWarm = true;
          set({ deviceWarm: true });
        }
        return;
      }
      if (unmetered === 0) {
        recordTrace(trace);
        if (trace.target === "cloud") cloudRunListener?.();
      }
      void kernelStore?.addTrace(trace, unmetered === 0);
      const patch: Partial<RuntimeState> = { traces: [trace, ...state.traces].slice(0, 50) };
      // Speed comes from warm runs only: the first run after a page load may be a cold start.
      if (isSample(trace, deviceWarm)) {
        speedSamples = addSample(speedSamples, trace.firstChunkMs);
        saveSamples(speedSamples);
        patch.deviceSpeed = speedOf(speedSamples);
        patch.firstWordMs = typicalFirstWordMs(speedSamples);
      }
      if (trace.target === "device") {
        if (!deviceWarm && state.coldStartMs === null && trace.firstChunkMs !== null) patch.coldStartMs = trace.firstChunkMs;
        deviceWarm = true;
        patch.deviceWarm = true;
      }
      set(patch);
    },
  });
  // Every task is stamped with the class policy at the moment it is made, so a task that waits in the queue (or is restored
  // after a restart) is still device-only when it finally runs, wherever the person is by then.
  kernel = { ...raw, plan: (task) => raw.plan(stampPolicy(task)), canEscalate: (task, reason) => raw.canEscalate(stampPolicy(task), reason), run: async (task, onChunk) => (await whenDeviceKnown(), raw.run(stampPolicy(task), onChunk)) };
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
  const [waiting, stored] = await Promise.all([store.jobs.all(), store.traces()]);
  const past = stored.slice(0, 50);
  // Someone else signed in, or this person signed out, while this was reading: none of it is theirs to see.
  if (mine !== epoch) return;
  rebuildMeter(stored);
  // Questions from Snap & Solve are answered into a screen that no longer exists: running them would spend a cloud call
  // nobody receives, so they are dropped. A task another open tab is still waiting on is left to that tab.
  const open = await otherOpenTabs();
  if (mine !== epoch) return;
  const { adopt, drop } = partitionRestored(waiting, TAB_ID, (origin) => open?.has(origin) ?? true);
  for (const job of adopt) if (!jobs.has(job.id)) jobs.set(job.id, job);
  for (const job of drop) await store.jobs.remove(job.id);
  if (drop.length > 0) notify(`${drop.length} Snap & Solve ${drop.length === 1 ? "question" : "questions"} from before the restart ${drop.length === 1 ? "was" : "were"} dropped. Ask again to get the answer.`);
  const seen = new Set(state.traces.map((trace) => trace.taskId));
  const restored = past.filter((trace) => !seen.has(trace.taskId));
  set({ traces: [...state.traces, ...restored].sort((a, b) => b.startedAt - a.startedAt).slice(0, 50) });
  syncQueue();
  if (state.online) void drainQueue();
}

// The route chip and the Lab say "credits" for a cloud result the credits project served (development only).
if (import.meta.env.DEV) {
  setProjectLookup((trace) => (trace.target !== "cloud" || trace.modelClass === "device" ? null : adapter?.routes()[trace.modelClass]?.project === "credits" ? "credits" : null));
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
/**
 * Until the first check of the on-device model has answered, the Kernel is told the device is not there, which sent any call made
 * in that moment (just after a page load) to the cloud with no device to fall back to. A run waits for that first answer,
 * for at most a few seconds, once.
 */
let deviceKnown = false;
let deviceKnownWaiters: Array<() => void> = [];
const markDeviceKnown = () => {
  deviceKnown = true;
  for (const wake of deviceKnownWaiters.splice(0)) wake();
};
export function whenDeviceKnown(maxMs = 3000): Promise<void> {
  if (deviceKnown || state.device !== "checking") return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      markDeviceKnown();
      resolve();
    }, maxMs);
    deviceKnownWaiters.push(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}

export async function refreshDeviceStatus(): Promise<void> {
  try {
    await checkDevice();
  } finally {
    markDeviceKnown();
  }
}

async function checkDevice(): Promise<void> {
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
  set({ warmingUp: true });
  try {
    await k.run({
      kind: "warmup",
      parts: [{ type: "text", text: "Reply with the word ready." }],
      privacy: "device-only",
    });
  } catch {
    // Not ready after all, or the run failed: nothing to warm, and the next status check may try again.
    warmUpScheduled = false;
  } finally {
    set({ warmingUp: false });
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
      if (step > lastStep && step < 4) notify(`Getting this device ready: ${step * 25}%`, { id: DEVICE_SETUP_TOAST, duration: Infinity });
      lastStep = Math.max(lastStep, step);
    });
    set({ device: "ready", downloadProgress: 1 });
    notify("Offline tutoring is ready", { id: DEVICE_SETUP_TOAST, duration: 5_000 });
    scheduleWarmUp();
  } catch {
    dismissNotice(DEVICE_SETUP_TOAST);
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
  // Leaving one person (for nobody, or for another): what screens hold in memory for them goes too.
  if (owner !== null) notifyCleared();
  epoch += 1;
  const leaving = owner;
  previousOwner = owner ?? previousOwner;
  owner = uid;
  // A direct switch from one person to another: the first person's database goes now, not only on an explicit sign-out.
  if (leaving && uid) void deleteKernelStore(`learning-os-kernel-${leaving}`);
  kernelStore?.close();
  kernelStore = null;
  jobs.clear();
  set({ traces: [], queue: [], queued: 0 });
  if (!uid) return;
  kernelStore = openKernelStore(`learning-os-kernel-${uid}`);
  // A queued photo that waited over a day is removed (it is the person's own material): say so, never silently.
  const expiredFor = epoch;
  kernelStore.onExpired((count) => {
    if (expiredFor === epoch) notify(count === 1 ? "A photo waiting over a day was removed. Snap it again." : `${count} photos waiting over a day were removed. Snap them again.`);
  });
  void restoreFromDevice();
}

const clearListeners = new Set<() => void>();
const notifyCleared = () => clearListeners.forEach((listener) => listener());
/** Run `listener` when a person signs out or another one takes over, so in-memory work (a Snap & Solve photo) never reaches the next person. Returns the way to stop listening. */
export function onSessionCleared(listener: () => void): () => void {
  clearListeners.add(listener);
  return () => void clearListeners.delete(listener);
}

/** Sign-out on a shared device: nothing one person queued or traced may carry over to the next. */
export function clearSessionState(leavingUid?: string): void {
  jobs.clear();
  // With someone signed in, `setSessionOwner(null)` below tells the listeners; with nobody it would not.
  if (owner === null) notifyCleared();
  const leaving = leavingUid ?? owner ?? previousOwner;
  setSessionOwner(null);
  if (leaving) void deleteKernelStore(`learning-os-kernel-${leaving}`);
  clearMeter();
  // How fast this device is belongs to the device, not the person, so the speed stays.
  set({ traces: [], queue: [], queued: 0 });
}

export function refreshQueue(): void {
  syncQueue();
}

/** Longest a tab waits for the queue lock before giving up this round (another tab holds it; its drain is long, or hung). */
const LOCK_WAIT_MS = 10 * 60_000;

function drainQueue(): Promise<void> {
  // One per person: the next person's drain must not be handed the previous one's.
  if (drainRun && drainRun.epoch === epoch) return drainRun.promise;
  const entry = { epoch, promise: drainQueueOnce().finally(() => void (drainRun === entry && (drainRun = null))) };
  drainRun = entry;
  return entry.promise;
}

async function drainQueueOnce(): Promise<void> {
  const k = getKernel();
  if (!k) return;
  if (jobs.size === 0 && !(await queue.all()).length) return; // another tab may have queued something since this one loaded
  const mine = epoch;
  const lockOwner = owner ?? "";
  // Everything the drain does is for the person who started it: if they sign out or someone else signs in, it stops.
  const isCurrent = () => mine === epoch;
  const run = async () => {
    if (!isCurrent()) return;
    draining = true;
    syncQueue();
    try {
      await k.drain({ isCurrent });
    } finally {
      draining = false;
      syncQueue();
    }
  };
  try {
    // Tabs take turns: the one that holds the lock runs what is waiting, then the next. Each re-reads the stored queue per task.
    // "Running" shows only once this tab has the lock; until then the tasks read "waiting".
    if (typeof navigator !== "undefined" && navigator.locks) {
      const gave = new AbortController();
      const giveUp = setTimeout(() => gave.abort(), LOCK_WAIT_MS);
      try {
        await navigator.locks.request(`learning-os-queue-${lockOwner}`, { signal: gave.signal }, run);
      } finally {
        clearTimeout(giveUp);
      }
    } else await run();
  } catch {
    // A failed run leaves its job queued; the next reconnect tries again. A lock wait that timed out is the same. It must not become an unhandled rejection.
  }
}

addEventListener("online", () => {
  set({ online: true });
  notify("You're back online.", { duration: 4_000 });
  void drainQueue();
});
// A tab that comes back to the front, or whose connection returned, looks again: a claim left by a tab that has since closed is taken back.
addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && state.online) void drainQueue();
});
/** What is said when the connection drops: only claim on-device tutoring when the model is there to do it. */
export function offlineAnnouncement(phone: boolean, device: DeviceStatus): string {
  return phone || device !== "ready" ? "You're offline. Reading, cards and multiple-choice practice still work." : "You're offline. On-device tutoring still works.";
}

addEventListener("offline", () => {
  set({ online: false });
  announce(offlineAnnouncement(isPhoneDevice, state.device));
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
      notify("You're back online.", { duration: 4_000 });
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

/** Set the Route sheet's preference. It takes effect on the next call and is kept on this device. */
export function setRoutePref(pref: RoutePref): void {
  if (pref === "auto") storage.remove(PREF_KEY);
  else storage.set(PREF_KEY, pref);
  set({ routePref: pref });
  announce(pref === "auto" ? "Automatic routing" : pref === "device" ? "Preferring this device" : "Preferring the cloud");
}

/**
 * Run one task through the Kernel, recording it as in flight for the route control while it runs. Every screen runs its
 * tasks through this (or `useKernelRun`, which calls it), never `kernel.run` directly.
 */
export async function runTask(task: Task, onChunk?: (text: string) => void) {
  const k = getKernel();
  if (!k) throw new Error("AI is not configured");
  const decision = k.plan(task);
  const id = crypto.randomUUID();
  const call: InflightCall = { id, kind: task.kind, target: decision.action === "run" ? decision.target : "cloud", startedAt: Date.now() };
  if (task.kind !== "warmup") set({ inflight: [...state.inflight, call] });
  try {
    const result = await k.run(task, onChunk);
    if (result.status === "done") rememberTask(result.trace.taskId, task);
    return result;
  } finally {
    set({ inflight: state.inflight.filter((c) => c.id !== id) });
  }
}

/** Run the same task the other way, from the trace list's "Run the other way". Needs the original task text, so only tasks kept in `recent` can be re-run. */
const recent = new Map<string, Task>();
export function rememberTask(taskId: string, task: Task): void {
  recent.set(taskId, task);
  if (recent.size > 20) recent.delete(recent.keys().next().value as string);
}
export const rememberedTask = (taskId: string): Task | undefined => recent.get(taskId);

/** The other side of a trace's answer. */
const otherSide = (trace: Pick<Trace, "target">): "device" | "cloud" => (trace.target === "device" ? "cloud" : "device");

/**
 * Whether "Run the other way" can run there now: the task is remembered and the Kernel would run its pinned copy on that side
 * (a ready device model and a prompt it can hold; or the cloud online and within the allowance, and not a device-only task).
 */
export function canRunOtherWay(trace: Pick<Trace, "taskId" | "target">): boolean {
  const task = recent.get(trace.taskId);
  const k = getKernel();
  if (!task || !k) return false;
  const want = otherSide(trace);
  const decision = k.plan(pinnedTo(task, want));
  return decision.action === "run" && decision.target === want;
}

/**
 * "Run the other way" (route sheet, trace list, the Tutor): run the same task again pinned to the other side, unmetered so it
 * does not count against the allowance as the learner's own work. Resolves with the new result, or null when the task is
 * no longer remembered (only this session's calls can be re-run).
 */
export async function runOtherWay(trace: Trace, onChunk?: (text: string) => void) {
  const task = recent.get(trace.taskId);
  if (!task) return null;
  return runUnmetered(() => runTask({ ...pinnedTo(task, otherSide(trace)), signal: undefined }, onChunk));
}

/** The Kernel with `run` routed through `runTask`, for helpers like `runStructured` that take a Kernel: their calls show on the route control too. */
export function trackedKernel(): Kernel | null {
  const k = getKernel();
  return k ? { ...k, run: (task, onChunk) => runTask(task, onChunk) } : null;
}
export const getRuntimeState = (): RuntimeState => state;

/** The environment the Kernel sees right now (device state, speed, preference, allowance), for the context planner. */
export const getEnv = (): Env => currentEnv();
