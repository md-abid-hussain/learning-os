import {
  applyLocalEvent,
  loadPackState,
  recordEvent,
  systemClock,
  type Clock,
  type EventInput,
  type EventStore,
  type PackState,
  type SnapshotStore,
  type StudyEvent,
} from "@learning-os/learner-model";
import { openDexieStorage } from "@learning-os/learner-model/dexie";
import { getDeviceId } from "./device";

/** What the study screens need from the learner model: where events live, who is writing them, and what time it is. */
export interface StudyDeps {
  events: EventStore;
  snapshots: SnapshotStore;
  clock: Clock;
  deviceId: () => string;
  /** Source of event ids. Defaults to crypto.randomUUID(). */
  newId?: () => string;
}

const byUser = new Map<string, StudyDeps>();
const listeners = new Set<(packId: string, source: unknown) => void>();

/**
 * The event log and snapshots of one signed-in person on this device (IndexedDB). Each person has their own database, so
 * someone who signs in on a shared browser never sees, or later uploads, another person's study events. Sync reads the
 * same log; nothing here talks to Firestore.
 */
export function studyDepsFor(uid: string): StudyDeps {
  let deps = byUser.get(uid);
  if (!deps) {
    const { events, snapshots } = openDexieStorage(`learning-os-learner-model:${uid}`);
    deps = { events, snapshots, clock: systemClock, deviceId: getDeviceId };
    byUser.set(uid, deps);
  }
  return deps;
}

/** Current state of a pack from the local log. */
export function loadStudyState(packId: string, use: StudyDeps): Promise<PackState> {
  return loadPackState({ store: use.events, snapshots: use.snapshots }, packId);
}

export interface Recorded {
  event: StudyEvent;
  state: PackState;
}

/**
 * Write one study event to the local log (before anything else, so it survives a closed tab), then fold it into the
 * state the screen holds. Works with no network. `source` lets the caller's own hook skip the reload it caused.
 */
export async function recordStudyEvent(
  input: EventInput,
  current: PackState,
  options: { deps: StudyDeps; source?: unknown },
): Promise<Recorded> {
  const use = options.deps;
  const event = await recordEvent(
    { store: use.events, clock: use.clock, deviceId: use.deviceId(), newId: use.newId },
    input,
  );
  const state = await applyLocalEvent(use.events, current, event);
  for (const listener of listeners) listener(input.packId, options.source);
  return { event, state };
}

/** Hear about events written anywhere in this tab, other than by `source`. */
export function onStudyEvent(listener: (packId: string, source: unknown) => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
