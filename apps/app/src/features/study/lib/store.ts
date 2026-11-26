import { openDexieStorage } from "@learning-os/learner-model/dexie";
import { stateDocId } from "@learning-os/schema";
import { storage } from "@/kernel/storage";

type Stores = ReturnType<typeof openDexieStorage>;
const stores = new Map<string, Stores>();

/**
 * This person's event log and snapshots on this device: one IndexedDB database per person, so what one learner studied is
 * never visible to the next who signs in here. Study screens record events into `events`; sync (P12) uploads from it.
 */
export function learnerStorage(uid: string): Stores {
  let opened = stores.get(uid);
  if (!opened) {
    opened = openDexieStorage(`learning-os-learner-${uid}`);
    stores.set(uid, opened);
  }
  return opened;
}

/** Forget the open handle of a person's store whose database was deleted: closing it lets the next `learnerStorage` open a fresh one. */
export function forgetLearnerStorage(uid: string): void {
  stores.get(uid)?.db.close();
  stores.delete(uid);
}

const DEVICE_KEY = "learningOs.deviceId.v1";

/** A stable id for this browser, written on every event it records. */
export function deviceId(): string {
  let id = storage.get(DEVICE_KEY);
  if (id === null || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) {
    id = crypto.randomUUID();
    storage.set(DEVICE_KEY, id);
  }
  return id;
}

/** The key the learner model files a pack's events under: pack ids are only unique inside one workspace, and a solo learner's is `p_<uid>`. */
export const packKeyFor = (uid: string, packId: string): string => stateDocId(`p_${uid}`, packId);
