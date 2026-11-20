import { z } from "zod";

export const EVENT_SCHEMA_VERSION = 1;

/** One learner interaction. Events are append-only; mastery is derived by replaying them. */
export const StudyEventSchema = z.object({
  v: z.literal(EVENT_SCHEMA_VERSION),
  id: z.string().min(1),
  ts: z.number().int().nonnegative(),
  deviceId: z.string().min(1),
  packId: z.string().min(1),
  conceptId: z.string().min(1),
  questionId: z.string().optional(),
  type: z.enum(["explained", "answered", "hint_used", "card_reviewed", "solution_viewed"]),
  outcome: z.enum(["correct", "partial", "incorrect", "none"]).default("none"),
  confidence: z.number().min(0).max(1).optional(),
  durationMs: z.number().int().nonnegative().optional(),
});
export type StudyEvent = z.infer<typeof StudyEventSchema>;

/** Total order used for replay, so every device derives the same state. */
export function compareEvents(a: StudyEvent, b: StudyEvent): number {
  return a.ts - b.ts || a.deviceId.localeCompare(b.deviceId) || a.id.localeCompare(b.id);
}

/** Merge event lists from several devices: de-duplicate by id, then order deterministically. */
export function mergeEvents(...lists: StudyEvent[][]): StudyEvent[] {
  const byId = new Map<string, StudyEvent>();
  for (const list of lists) for (const event of list) byId.set(event.id, event);
  return [...byId.values()].sort(compareEvents);
}
