import type { StudyEvent } from "@learning-os/schema";
import { applyOrdered, cloneState } from "./state";
import { compareKeys, keyOf, mergeEventLists } from "./order";
import { MODEL_VERSION } from "./params";
import type { EventKey, PackState } from "./types";

export const SNAPSHOT_FORMAT = 1;

/** A rebuildable copy of a pack's derived state, safe to store locally or in Firestore. */
export interface Snapshot {
  format: typeof SNAPSHOT_FORMAT;
  modelVersion: number;
  packId: string;
  /** Order key of the last event included; events after it are the ones still to replay. */
  eventWatermark: EventKey | null;
  eventCount: number;
  state: PackState;
}

/** The snapshot cannot be extended with these events. Rebuild the state from the full event log instead. */
export class StaleSnapshotError extends Error {
  constructor(readonly reason: "format" | "model-version" | "config" | "late-event", detail: string) {
    super(`Snapshot is stale (${reason}): ${detail}`);
    this.name = "StaleSnapshotError";
  }
}

/** Copy a value with object keys sorted, so equal states always serialise to identical JSON. */
export function canonical<T>(value: T): T {
  if (Array.isArray(value)) return value.map(canonical) as T;
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) out[key] = canonical((value as Record<string, unknown>)[key]);
    return out as T;
  }
  return value;
}

export function snapshot(state: PackState): Snapshot {
  const copy = canonical(cloneState(state));
  return {
    format: SNAPSHOT_FORMAT,
    modelVersion: copy.modelVersion,
    packId: copy.packId,
    eventWatermark: copy.eventWatermark,
    eventCount: copy.eventCount,
    state: copy,
  };
}

/**
 * Rebuild state from a snapshot plus events that arrived after it. The result equals a full replay of
 * every event. Events already in the snapshot's recent-id window are ignored as duplicates. An event that
 * sorts before the watermark and is not a known duplicate means the snapshot cannot be extended, and
 * StaleSnapshotError is thrown so the caller can fall back to a full replay.
 */
export function restore(
  snap: Snapshot,
  newerEvents: readonly StudyEvent[],
  options: { tzOffsetMinutes?: number } = {},
): PackState {
  if (snap.format !== SNAPSHOT_FORMAT) throw new StaleSnapshotError("format", `unknown format ${snap.format}`);
  if (snap.modelVersion !== MODEL_VERSION || snap.state.modelVersion !== MODEL_VERSION) {
    throw new StaleSnapshotError("model-version", `snapshot ${snap.modelVersion}, code ${MODEL_VERSION}`);
  }
  if (options.tzOffsetMinutes !== undefined && options.tzOffsetMinutes !== snap.state.config.tzOffsetMinutes) {
    throw new StaleSnapshotError("config", "time zone offset changed");
  }
  const state = cloneState(snap.state);
  const known = new Set(state.recentIds);
  const fresh: StudyEvent[] = [];
  for (const event of mergeEventLists(newerEvents.filter((e) => e.packId === state.packId))) {
    if (known.has(event.id)) continue;
    if (state.eventWatermark !== null && compareKeys(keyOf(event), state.eventWatermark) <= 0) {
      throw new StaleSnapshotError("late-event", `event ${event.id} sorts before the watermark`);
    }
    // The events a void takes back may already be folded into the snapshot: only a rebuild from the log can leave them out.
    if (event.type === "voided") throw new StaleSnapshotError("late-event", `event ${event.id} voids an earlier event`);
    fresh.push(event);
  }
  return applyOrdered(state, fresh);
}
