import { StudyEventSchema, type KnownEventType, type StudyEvent } from "@learning-os/schema";
import { prepareSessions, type BatchOptions } from "./batcher";
import { OutOfOrderEventError, applyEvent, replay } from "./state";
import { restore, snapshot, StaleSnapshotError } from "./snapshot";
import type { EventStore, SnapshotStore, SyncTransport } from "./storage";
import { summarise } from "./summary";
import type { Clock, PackState } from "./types";

export interface LoadDeps {
  store: EventStore;
  snapshots: SnapshotStore;
}

export interface LoadOptions {
  tzOffsetMinutes?: number;
}

/**
 * Current state of a pack on this device. Loads the stored snapshot and replays only the events that arrived
 * after it; if the snapshot cannot be extended (a late event from another device, a new model version) it
 * rebuilds from the full local log. Either way the result equals a full replay. The snapshot is then refreshed.
 */
export async function loadPackState(deps: LoadDeps, packId: string, options: LoadOptions = {}): Promise<PackState> {
  const record = await deps.snapshots.get(packId);
  if (record !== null) {
    try {
      const { events, seq } = await deps.store.readSince(packId, record.seq);
      const state = restore(record.snapshot, events, options);
      if (events.length > 0) await deps.snapshots.put(packId, { snapshot: snapshot(state), seq });
      return state;
    } catch (error) {
      if (!(error instanceof StaleSnapshotError)) throw error;
    }
  }
  const seq = await deps.store.latestSeq();
  const state = replay(await deps.store.readAll(packId), { packId, ...options });
  await deps.snapshots.put(packId, { snapshot: snapshot(state), seq });
  return state;
}

export interface RecordDeps {
  store: EventStore;
  clock: Clock;
  deviceId: string;
  /** Source of event ids. Defaults to crypto.randomUUID(). */
  newId?: () => string;
}

/** What this app writes: only the kinds it knows, so a typo cannot be stored and then ignored by replay. */
export type EventInput = Pick<StudyEvent, "packId" | "conceptId"> & { type: KnownEventType } &
  Partial<Pick<StudyEvent, "questionId" | "outcome" | "confidence" | "durationMs" | "rating" | "ranOn" | "voids">> & {
    /** Stamp the event later than this timestamp. A void passes the time of the event it takes back, so it always sorts after it. */
    notBefore?: number;
  };

/**
 * Stamp an interaction with an id, the device id and a timestamp, and write it to the outbox. The timestamp is
 * the clock's time, but never earlier than one millisecond after this device's previous event (kept in the
 * store), so a clock set back or two events in one millisecond cannot reorder this device's own events.
 */
export async function recordEvent(deps: RecordDeps, input: EventInput): Promise<StudyEvent> {
  const event: StudyEvent = {
    v: 1,
    id: (deps.newId ?? (() => crypto.randomUUID()))(),
    ts: Math.max(await deps.store.nextTs(deps.clock.now()), (input.notBefore ?? -1) + 1),
    deviceId: deps.deviceId,
    packId: input.packId,
    conceptId: input.conceptId,
    type: input.type,
    outcome: input.outcome ?? "none",
  };
  if (input.questionId !== undefined) event.questionId = input.questionId;
  if (input.confidence !== undefined) event.confidence = input.confidence;
  if (input.durationMs !== undefined) event.durationMs = input.durationMs;
  if (input.rating !== undefined) event.rating = input.rating;
  if (input.ranOn !== undefined) event.ranOn = input.ranOn;
  if (input.voids !== undefined) event.voids = input.voids;
  await deps.store.append([event]);
  return event;
}

/**
 * Fold a just-recorded event into a state the UI already holds. Normally this is `applyEvent`. If the event sorts
 * before the state's watermark (another device's clock runs ahead, so its newest event is "in the future"), it
 * rebuilds the state by replaying the local log instead of throwing. The event must already be in the store,
 * which `recordEvent` guarantees. The result always equals a full replay.
 */
export async function applyLocalEvent(store: EventStore, state: PackState, event: StudyEvent): Promise<PackState> {
  try {
    return applyEvent(state, event);
  } catch (error) {
    if (!(error instanceof OutOfOrderEventError)) throw error;
    return replay(await store.readAll(state.packId), {
      packId: state.packId,
      tzOffsetMinutes: state.config.tzOffsetMinutes,
    });
  }
}

export interface SyncDeps extends LoadDeps {
  transport: SyncTransport;
  clock: Clock;
  batch?: BatchOptions;
  tzOffsetMinutes?: number;
  /**
   * Applied to every valid event downloaded from another device before it is stored. Used to give events from a device that
   * still writes bare pack ids the workspace-scoped key this one uses (MD-343).
   */
  upgradeEvent?: (event: StudyEvent) => StudyEvent;
}

export interface SyncOptions {
  /**
   * Upload even a study session that may still be in progress. Pass it when the page is hidden, on sign-out and
   * for a manual "sync now". Otherwise the latest session of this device waits until the learner has been idle.
   */
  force?: boolean;
}

export interface SyncResult {
  uploadedSessions: string[];
  failedSessions: { sessionId: string; error: unknown }[];
  /** New events added to the local log from downloaded sessions. */
  downloadedEvents: number;
  /** Downloaded events that failed validation (unknown version, bad outcome and so on) and were skipped. */
  invalidEvents: number;
  /** Packs touched by an upload or a download in this round. */
  packs: string[];
  summariesWritten: string[];
  /** Packs whose summary is still owed but was not attempted because the download failed. */
  summariesSkipped: string[];
  /** Summaries that could not be built or written. They stay pending and are retried on the next sync. */
  summaryFailures: { packId: string; error: unknown }[];
  downloadError?: unknown;
  /** The download hit the transport's page cap: more sessions are waiting, so no summary was written this round. */
  downloadIncomplete?: boolean;
  /** Uploading stopped after a timeout: the server is unreachable, so the remaining sessions were not tried. */
  uploadStoppedEarly?: boolean;
}

const isTimeout = (error: unknown): boolean =>
  typeof error === "object" && error !== null && (error as { code?: unknown }).code === "timeout";

/**
 * One round of sync:
 * 1. upload sealed sessions (a failure leaves the session sealed for the next round);
 * 2. download other devices' sessions, validate each event, and add the valid ones to the local log;
 * 3. write the teacher summary of every pack owed one.
 *
 * Packs touched by an upload or download are added to a persistent "summary pending" set, and a pack leaves it
 * only after its summary was written. A summary is built from the full local log, so none is written in a round
 * whose download failed or stopped at the page cap (it would be missing other devices' events and could overwrite a better one); those
 * packs stay pending. Nothing is lost on any failure: the download position only moves after the events are
 * saved, and every failure is reported in the result.
 */
export async function syncOnce(deps: SyncDeps, options: SyncOptions = {}): Promise<SyncResult> {
  const result: SyncResult = {
    uploadedSessions: [],
    failedSessions: [],
    downloadedEvents: 0,
    invalidEvents: 0,
    packs: [],
    summariesWritten: [],
    summariesSkipped: [],
    summaryFailures: [],
  };
  const touched = new Set<string>();

  const sessions = await prepareSessions(deps.store, {
    ...deps.batch,
    now: deps.clock.now(),
    force: options.force === true,
  });
  for (const session of sessions) {
    try {
      await deps.transport.uploadSession(session);
      await deps.store.markSessionSent(session.id);
      result.uploadedSessions.push(session.id);
      for (const e of session.events) touched.add(e.packId);
    } catch (error) {
      result.failedSessions.push({ sessionId: session.id, error });
      // An unreachable server would make every further session wait out its own timeout: stop after the first.
      if (isTimeout(error)) {
        result.uploadStoppedEarly = true;
        break;
      }
    }
  }

  let downloaded = false;
  try {
    const { sessions: remote, cursor, hasMore, error } = await deps.transport.downloadSessions(await deps.store.getCursor());
    for (const session of remote) {
      const valid: StudyEvent[] = [];
      for (const raw of Array.isArray(session.events) ? (session.events as unknown[]) : []) {
        const parsed = StudyEventSchema.safeParse(raw);
        if (parsed.success) valid.push(deps.upgradeEvent ? deps.upgradeEvent(parsed.data) : parsed.data);
        else result.invalidEvents += 1;
      }
      result.downloadedEvents += await deps.store.append(valid, { remote: true });
      for (const e of valid) touched.add(e.packId);
    }
    // The position moves only after the events before it are saved, and only as far as the transport delivered.
    await deps.store.setCursor(cursor);
    if (error !== undefined) result.downloadError = error;
    else if (hasMore === true) result.downloadIncomplete = true;
    else downloaded = true;
  } catch (error) {
    result.downloadError = error;
  }

  result.packs = [...touched].sort();
  await deps.store.addPendingSummaries(result.packs);
  const owed = await deps.store.pendingSummaries();
  if (!downloaded) {
    result.summariesSkipped = owed;
    return result;
  }
  for (const packId of owed) {
    try {
      const state = await loadPackState(deps, packId, { tzOffsetMinutes: deps.tzOffsetMinutes });
      await deps.transport.writeSummary(summarise(state, deps.clock.now()));
      await deps.store.clearPendingSummary(packId);
      result.summariesWritten.push(packId);
    } catch (error) {
      result.summaryFailures.push({ packId, error });
    }
  }
  return result;
}
