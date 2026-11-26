import {
  applyLocalEvent,
  loadPackState,
  recordEvent,
  type Clock,
  type EventInput,
  type EventStore,
  type PackState,
  type SnapshotStore,
  type StudyEvent,
} from "@learning-os/learner-model";
import { announceStudyEvent } from "./studyEvents";

/** What the study screens need from the learner model: where events live, who is writing them, and what time it is. */
export interface StudyDeps {
  events: EventStore;
  snapshots: SnapshotStore;
  clock: Clock;
  deviceId: () => string;
  /** Source of event ids. Defaults to crypto.randomUUID(). */
  newId?: () => string;
  /**
   * False while sign-in has not finished (the uid these deps were built for is only a guess, `local`): reading is fine, writing is
   * refused, since an event would be filed under the wrong person. Absent means settled.
   */
  settled?: boolean;
}

/** A study event was recorded before sign-in finished, so it was not saved (the screens do not offer writes in that window). */
export class StudyWriteRefused extends Error {
  constructor() {
    super("Sign-in has not finished, so this study event was not saved.");
    this.name = "StudyWriteRefused";
  }
}

/**
 * Current state of a pack from the local log. `packKey` is `stateDocId(workspaceId, packId)`: pack ids are only unique
 * inside one workspace, so the learner model keys everything by both (MD-343).
 */
export function loadStudyState(packKey: string, use: StudyDeps): Promise<PackState> {
  return loadPackState({ store: use.events, snapshots: use.snapshots }, packKey);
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
  if (use.settled === false) throw new StudyWriteRefused();
  const event = await recordEvent(
    { store: use.events, clock: use.clock, deviceId: use.deviceId(), newId: use.newId },
    input,
  );
  const state = await applyLocalEvent(use.events, current, event);
  announceStudyEvent(input.packId, options.source);
  return { event, state };
}

/**
 * Take events back: one `voided` event for each, stamped after the event it takes back, written the same way as any other
 * (the log first, then folded into the state, which a void always rebuilds from the log). Returns the state afterwards.
 */
export async function voidEvents(
  packKey: string,
  targets: readonly Pick<StudyEvent, "id" | "conceptId" | "ts">[],
  options: { deps: StudyDeps; source?: unknown },
): Promise<PackState> {
  let state = await loadStudyState(packKey, options.deps);
  for (const t of targets) {
    ({ state } = await recordStudyEvent({ packId: packKey, conceptId: t.conceptId, type: "voided", voids: t.id, notBefore: t.ts }, state, options));
  }
  return state;
}

export { onStudyEvent } from "./studyEvents";
