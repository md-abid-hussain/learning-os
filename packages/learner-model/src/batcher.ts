import type { StudyEvent } from "@learning-os/schema";
import { compareKeys, compareStrings } from "./order";
import { SESSION } from "./params";
import type { EventStore, SessionBatch } from "./storage";

export interface BatchOptions {
  /** Most events in one session document. Defaults to 300, the limit in the system design. */
  maxEvents?: number;
  /** A pause longer than this starts a new session. Defaults to 30 minutes. */
  idleGapMs?: number;
}

/** Stable id for a session: derived from the device and its first event, so it never depends on upload time. */
export function sessionIdFor(deviceId: string, firstEventId: string): string {
  return `s_${deviceId}_${firstEventId}`.replace(/[^A-Za-z0-9_.-]/g, "_");
}

/**
 * Group events into study sessions. Events are split by device, ordered, and cut where the learner paused
 * for longer than `idleGapMs` or the session reached `maxEvents`. The same events always give the same sessions.
 */
export function groupIntoSessions(events: readonly StudyEvent[], options: BatchOptions = {}): SessionBatch[] {
  const maxEvents = options.maxEvents ?? SESSION.maxEvents;
  const idleGapMs = options.idleGapMs ?? SESSION.idleGapMs;
  if (!Number.isInteger(maxEvents) || maxEvents < 1) throw new RangeError("maxEvents must be a positive integer");

  const sessions: SessionBatch[] = [];
  const sorted = [...events].sort((a, b) => compareStrings(a.deviceId, b.deviceId) || compareKeys(a, b));
  let current: StudyEvent[] = [];
  const flush = () => {
    const first = current[0];
    const last = current[current.length - 1];
    if (first === undefined || last === undefined) return;
    sessions.push({
      id: sessionIdFor(first.deviceId, first.id),
      deviceId: first.deviceId,
      startedAt: first.ts,
      endedAt: last.ts,
      events: current,
    });
    current = [];
  };
  for (const event of sorted) {
    const last = current[current.length - 1];
    if (
      last !== undefined &&
      (last.deviceId !== event.deviceId || event.ts - last.ts > idleGapMs || current.length >= maxEvents)
    ) {
      flush();
    }
    current.push(event);
  }
  flush();
  return sessions.sort((a, b) => a.startedAt - b.startedAt || compareStrings(a.id, b.id));
}

/**
 * Sessions ready to upload. Sessions sealed by an earlier attempt come back unchanged, so a retry sends the
 * same payload under the same id. Events not yet in any session are grouped and sealed now.
 */
export async function prepareSessions(store: EventStore, options: BatchOptions = {}): Promise<SessionBatch[]> {
  const pending = await store.pendingSessions();
  const sealed = new Set(pending.flatMap((s) => s.events.map((e) => e.id)));
  const fresh = groupIntoSessions(
    (await store.readUnsent()).filter((e) => !sealed.has(e.id)),
    options,
  );
  for (const session of fresh) await store.sealSession(session);
  return [...pending, ...fresh].sort((a, b) => a.startedAt - b.startedAt || compareStrings(a.id, b.id));
}
