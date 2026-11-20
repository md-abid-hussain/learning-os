import type { StudyEvent } from "@learning-os/schema";
import { prepareSessions, type BatchOptions } from "./batcher";
import { replay } from "./state";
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

export type EventInput = Pick<StudyEvent, "packId" | "conceptId" | "type"> &
  Partial<Pick<StudyEvent, "questionId" | "outcome" | "confidence" | "durationMs">>;

/** Stamp an interaction with an id, the device id and the clock's time, and write it to the outbox. */
export async function recordEvent(deps: RecordDeps, input: EventInput): Promise<StudyEvent> {
  const event: StudyEvent = {
    v: 1,
    id: (deps.newId ?? (() => crypto.randomUUID()))(),
    ts: Math.floor(deps.clock.now()),
    deviceId: deps.deviceId,
    packId: input.packId,
    conceptId: input.conceptId,
    type: input.type,
    outcome: input.outcome ?? "none",
  };
  if (input.questionId !== undefined) event.questionId = input.questionId;
  if (input.confidence !== undefined) event.confidence = input.confidence;
  if (input.durationMs !== undefined) event.durationMs = input.durationMs;
  await deps.store.append([event]);
  return event;
}

export interface SyncDeps extends LoadDeps {
  transport: SyncTransport;
  clock: Clock;
  batch?: BatchOptions;
  tzOffsetMinutes?: number;
}

export interface SyncResult {
  uploadedSessions: string[];
  failedSessions: { sessionId: string; error: unknown }[];
  downloadedEvents: number;
  /** Packs whose state changed because of downloaded events, or whose events were uploaded. */
  packs: string[];
  summariesWritten: string[];
  downloadError?: unknown;
}

/**
 * One round of sync: upload sealed sessions, download other devices' sessions into the local log, then write
 * a fresh teacher summary for every pack that changed. A failure on one step does not stop the others and
 * nothing is lost: unsent sessions stay sealed and the download position only moves after a successful save.
 */
export async function syncOnce(deps: SyncDeps): Promise<SyncResult> {
  const result: SyncResult = {
    uploadedSessions: [],
    failedSessions: [],
    downloadedEvents: 0,
    packs: [],
    summariesWritten: [],
  };
  const touched = new Set<string>();

  for (const session of await prepareSessions(deps.store, deps.batch)) {
    try {
      await deps.transport.uploadSession(session);
      await deps.store.markSessionSent(session.id);
      result.uploadedSessions.push(session.id);
      for (const e of session.events) touched.add(e.packId);
    } catch (error) {
      result.failedSessions.push({ sessionId: session.id, error });
    }
  }

  try {
    const { sessions, cursor } = await deps.transport.downloadSessions(await deps.store.getCursor());
    for (const session of sessions) {
      const events = session.events;
      result.downloadedEvents += await deps.store.append(events, { remote: true });
      for (const e of events) touched.add(e.packId);
    }
    await deps.store.setCursor(cursor);
  } catch (error) {
    result.downloadError = error;
  }

  result.packs = [...touched].sort();
  for (const packId of result.packs) {
    try {
      const state = await loadPackState(deps, packId, { tzOffsetMinutes: deps.tzOffsetMinutes });
      await deps.transport.writeSummary(summarise(state, deps.clock.now()));
      result.summariesWritten.push(packId);
    } catch {
      // The summary is rebuilt from the log on the next sync, so a failed write loses nothing.
    }
  }
  return result;
}
