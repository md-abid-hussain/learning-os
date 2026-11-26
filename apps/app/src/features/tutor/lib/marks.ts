import { db } from "@/data/db";
import type { StudyDeps } from "@/features/study/lib/learner";
import type { Noted } from "./verdictRun";

/**
 * The marks the tutor wrote after its last answer ("Marked right: ..."), kept on this device so they survive a reload. Whether
 * one was taken back is read from the learner log (a `voided` event for it), never stored, so it cannot disagree with it.
 */
export interface Marks {
  messageId: string;
  items: Noted[];
}

const keyOf = (threadId: string) => `tutor-marks:${threadId}`;

export const saveMarks = (threadId: string, marks: Marks) => db.kv.put({ key: keyOf(threadId), value: marks, updatedAt: Date.now() });
export const clearMarks = (threadId: string) => db.kv.delete(keyOf(threadId));

/**
 * Note: "undone" is found by reading each pack's log for `voided` events, because the event store has no lookup by the id a void
 * points at. That is one read per thread open; a store index on `voids` would make it a point lookup.
 */
export async function loadMarks(threadId: string, deps: StudyDeps): Promise<Marks | null> {
  const stored = (await db.kv.get(keyOf(threadId)))?.value as Marks | undefined;
  if (!stored || !Array.isArray(stored.items) || stored.items.length === 0) return null;
  const voided = new Set<string>();
  for (const packKey of new Set(stored.items.map((i) => i.packKey))) {
    for (const e of await deps.events.readAll(packKey)) if (e.type === "voided" && e.voids) voided.add(e.voids);
  }
  return { messageId: stored.messageId, items: stored.items.map((i) => ({ ...i, undone: voided.has(i.eventId) })) };
}
