import {
  withoutVoided,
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

/** What the study screens need from the learner model: where events live, who is writing them, and what time it is. */
export interface StudyDeps {
  events: EventStore;
  snapshots: SnapshotStore;
  clock: Clock;
  deviceId: () => string;
  /** Source of event ids. Defaults to crypto.randomUUID(). */
  newId?: () => string;
}

const listeners = new Set<(packId: string, source: unknown) => void>();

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
  const event = await recordEvent(
    { store: use.events, clock: use.clock, deviceId: use.deviceId(), newId: use.newId },
    input,
  );
  const state = await applyLocalEvent(use.events, current, event);
  for (const listener of listeners) listener(input.packId, options.source);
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

/**
 * The events that make a card and keep it alive: the missed or partial answers, the solution views and the reviews of that
 * question, not counting any already taken back. Voiding them removes the card; right answers are left alone.
 */
export async function cardEventsOf(packKey: string, questionId: string, deps: StudyDeps): Promise<StudyEvent[]> {
  const live = withoutVoided(await deps.events.readAll(packKey));
  return live.filter(
    (e) => e.questionId === questionId && (e.type === "card_reviewed" || e.type === "solution_viewed" || (e.type === "answered" && (e.outcome === "incorrect" || e.outcome === "partial"))),
  );
}

/** Hear about events written anywhere in this tab, other than by `source`. */
export function onStudyEvent(listener: (packId: string, source: unknown) => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
