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
 * Firestore read), and forced when the page is hidden or the person signs out.
 */

/** Calm on purpose: the free plan allows 50,000 reads a day across everyone. */
export const SYNC_INTERVAL_MS = 5 * 60_000;
/** Sign-out waits at most this long for the last upload. Whatever is left stays on the device for the next sign-in. */
const FLUSH_DEADLINE_MS = 6_000;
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
  controller: SyncController;
  stop(): void;
}
let running: Running | null = null;

export function startLearnerSync(db: Firestore, uid: string): void {
  if (running?.uid === uid) return;
  stopLearnerSync();
  setSyncState("synced"); // nothing of the previous person's chip state carries over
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
    }),
  };
  const controller = createSyncController({
    run: ({ force }) => syncOnce(deps, { force }),
    isOnline: () => navigator.onLine,
    setState: setSyncState,
  });

  const ask = (force = false) => void controller.request({ force });
  const onVisibility = () => ask(document.visibilityState === "hidden");
  const onPageHide = () => ask(true);
  const onOnline = () => ask();
  const timer = setInterval(() => {
    if (document.visibilityState === "visible") ask();
  }, SYNC_INTERVAL_MS);
  document.addEventListener("visibilitychange", onVisibility);
  addEventListener("pagehide", onPageHide);
  addEventListener("online", onOnline);
  ask();

  running = {
    uid,
    controller,
    stop() {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      removeEventListener("pagehide", onPageHide);
      removeEventListener("online", onOnline);
    },
  };
}

export function stopLearnerSync(): void {
  running?.stop();
  running = null;
}

/** "Sync now". */
export function requestSync(options: { force?: boolean } = {}): Promise<void> {
  return running?.controller.request(options) ?? Promise.resolve();
}

/**
 * Upload everything sealed and the session in progress before the person signs out. Never throws and never waits
 * longer than the deadline: a failed or slow upload stays on this device and is retried at the next sign-in.
 */
export async function flushLearnerSync(): Promise<void> {
  if (!running) return;
  const deadline = new Promise<void>((resolve) => setTimeout(resolve, FLUSH_DEADLINE_MS));
  await Promise.race([running.controller.request({ force: true }).catch(() => undefined), deadline]);
}
