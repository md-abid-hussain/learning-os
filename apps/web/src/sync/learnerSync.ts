import { deleteNotesStore } from "../notes/notes";
import type { Firestore } from "firebase/firestore";
import { openDexieStorage } from "@learning-os/learner-model/dexie";
import { syncOnce, systemClock, type SyncDeps } from "@learning-os/learner-model";
import { setSyncState } from "../ai/runtime";
import { storage } from "../lib/storage";
import { createSyncController, type SyncController } from "./controller";
import { createFirestoreTransport } from "./firestoreTransport";
import { splitStateDocId } from "@learning-os/schema";
import { adoptLegacyPackId, isPackOnServer } from "./packOrigins";

/**
 * Learner sync for the signed-in person: one `syncOnce` round when the app starts, when the connection comes back,
 * when the tab becomes visible, every five minutes while it is visible (each round with nothing new costs one
 * Firestore read), and forced when the page is hidden (at most once every two minutes) or the person signs out.
 *
 * Only one tab per person runs these rounds: the tab that holds a Web Lock. Every tab records into the same IndexedDB
 * database, so the leader uploads what the others wrote; when the leader closes, the lock passes to another tab.
 */

/** Calm on purpose: the free plan allows 50,000 reads a day across everyone. */
export const SYNC_INTERVAL_MS = 5 * 60_000;
/** Sign-out waits at most this long for the last upload. Whatever is left stays on the device for the next sign-in. */
const FLUSH_DEADLINE_MS = 6_000;
/** A page hide seals and uploads the session in progress. Without a gap, switching tabs all day would upload dozens of tiny sessions. */
export const FORCE_MIN_GAP_MS = 2 * 60_000;
const DEVICE_KEY = "learning-os:device-id";

/** This browser's id: a UUID, which fits the `[A-Za-z0-9_-]{1,64}` the session ids are built from. */
export function deviceId(): string {
  let id = storage.get(DEVICE_KEY);
  if (id === null || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) {
    id = crypto.randomUUID();
    storage.set(DEVICE_KEY, id);
  }
  return id;
}

type Stores = ReturnType<typeof openDexieStorage>;
const stores = new Map<string, Stores>();

/**
 * This person's event log and snapshots on this device. One IndexedDB database per person, so nothing one person
 * studied is visible to the next one who signs in here. The study screens record events into `events`.
 */
export function learnerStorage(uid: string): Stores {
  let opened = stores.get(uid);
  if (!opened) {
    // Study data from before pack ids were scoped to a workspace (MD-343) is rewritten once, when the database is upgraded.
    opened = openDexieStorage(`learning-os-learner-${uid}`, undefined, (packKey) => adoptLegacyPackId(uid, packKey));
    stores.set(uid, opened);
  }
  return opened;
}

/** Delete one person's study database from this device. Only for a guest who can never sign back in. */
export async function deleteLearnerStorage(uid: string): Promise<void> {
  const opened = learnerStorage(uid);
  stores.delete(uid);
  await opened.db.delete();
  await deleteNotesStore(uid);
}

interface Running {
  uid: string;
  /** Null while another tab is the leader and this one is waiting for the lock. */
  controller: SyncController | null;
  stop(): void;
}
let running: Running | null = null;

/**
 * Run `work` while this tab holds the person's sync lock; `work` returns what to call to stop. Browsers without Web
 * Locks run it at once (every tab syncs: wasteful, never wrong, since uploads are idempotent).
 */
function whileLeader(uid: string, work: () => () => void): () => void {
  if (typeof navigator === "undefined" || !navigator.locks) return work();
  const abort = new AbortController();
  let release: (() => void) | null = null;
  let stopWork: (() => void) | null = null;
  let stopped = false;
  navigator.locks
    .request(`learning-os-sync-${uid}`, { signal: abort.signal }, () => {
      if (stopped) return undefined; // stopped between the grant and this callback: give the lock straight back
      stopWork = work();
      return new Promise<void>((resolve) => {
        release = resolve;
      });
    })
    .catch(() => undefined); // aborted while waiting
  return () => {
    stopped = true;
    abort.abort();
    stopWork?.();
    release?.();
  };
}

export function startLearnerSync(db: Firestore, uid: string): void {
  if (running?.uid === uid) return;
  stopLearnerSync();
  setSyncState("synced"); // nothing of the previous person's chip state carries over
  const entry: Running = { uid, controller: null, stop: () => undefined };
  running = entry;
  entry.stop = whileLeader(uid, () => {
    const stopRounds = startRounds(db, uid, (controller) => {
      entry.controller = controller;
    });
    return () => {
      entry.controller = null;
      stopRounds();
    };
  });
}

function startRounds(db: Firestore, uid: string, onController: (controller: SyncController) => void): () => void {
  const { events, snapshots } = learnerStorage(uid);
  const deps: SyncDeps = {
    store: events,
    snapshots,
    clock: systemClock,
    tzOffsetMinutes: -new Date().getTimezoneOffset(),
    // A device that still writes bare pack ids sends events too: give them the same key as this device's own.
    upgradeEvent: (event) => {
      const packId = adoptLegacyPackId(uid, event.packId);
      return packId === event.packId ? event : { ...event, packId };
    },
    transport: createFirestoreTransport({
      db,
      uid,
      workspaceOf: (packKey) => {
        const scoped = splitStateDocId(packKey);
        return scoped !== null && isPackOnServer(uid, scoped.workspaceId, scoped.packId) ? scoped.workspaceId : null;
      },
      onSkipped: ({ sessionId, reason }) => console.warn(`Sync stopped at session ${sessionId}: ${reason}`),
      onQuarantined: ({ sessionId, attempts }) =>
        console.warn(`Session ${sessionId} was refused ${attempts} times; it stays on this device and is not retried until the app restarts.`),
    }),
  };
  const controller = createSyncController({
    run: ({ force }) => syncOnce(deps, { force }),
    isOnline: () => navigator.onLine,
    setState: setSyncState,
  });
  onController(controller);

  let lastForced = Number.NEGATIVE_INFINITY;
  const ask = (force = false, exempt = false) => {
    if (force && !exempt) {
      const at = Date.now();
      // Hiding the page again within the gap runs an ordinary round (sealed sessions only).
      if (at - lastForced < FORCE_MIN_GAP_MS) force = false;
      else lastForced = at;
    }
    if (force && exempt) lastForced = Date.now();
    void controller.request({ force });
  };
  const onVisibility = () => ask(document.visibilityState === "hidden");
  // Closing the page is the last chance to seal the session in progress: never held back by the gap.
  const onPageHide = () => ask(true, true);
  const onOnline = () => ask();
  // The leader tab may be in the background while another tab is in front, so the interval does not wait for visibility.
  const timer = setInterval(() => ask(), SYNC_INTERVAL_MS);
  document.addEventListener("visibilitychange", onVisibility);
  addEventListener("pagehide", onPageHide);
  addEventListener("online", onOnline);
  ask();
  return () => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", onVisibility);
    removeEventListener("pagehide", onPageHide);
    removeEventListener("online", onOnline);
  };
}

export function stopLearnerSync(): void {
  running?.stop();
  running = null;
}

/** "Sync now". */
export function requestSync(options: { force?: boolean } = {}): Promise<void> {
  return running?.controller?.request(options) ?? Promise.resolve();
}

/**
 * Upload everything sealed and the session in progress before the person signs out. Never throws and never waits
 * longer than the deadline: a failed or slow upload stays on this device and is retried at the next sign-in.
 */
export async function flushLearnerSync(): Promise<void> {
  const controller = running?.controller;
  if (!controller) return; // this tab is not the one syncing: the leader uploads what was recorded here
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, FLUSH_DEADLINE_MS);
  });
  try {
    await Promise.race([controller.request({ force: true }).catch(() => undefined), deadline]);
  } finally {
    clearTimeout(timer);
  }
}
