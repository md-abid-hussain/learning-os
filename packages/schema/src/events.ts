import { z } from "zod";

export const EVENT_SCHEMA_VERSION = 1;

export const KNOWN_EVENT_TYPES = ["explained", "answered", "hint_used", "card_reviewed", "solution_viewed", "voided", "card_removed"] as const;
export type KnownEventType = (typeof KNOWN_EVENT_TYPES)[number];
export const isKnownEventType = (type: string): type is KnownEventType => (KNOWN_EVENT_TYPES as readonly string[]).includes(type);

/** One learner interaction. Events are append-only; mastery is derived by replaying them. */
export const StudyEventSchema = z.object({
  v: z.literal(EVENT_SCHEMA_VERSION),
  id: z.string().min(1).max(64),
  ts: z.number().int().nonnegative(),
  deviceId: z.string().min(1).max(64),
  packId: z.string().min(1),
  conceptId: z.string().min(1),
  questionId: z.string().optional(),
  /**
   * The kinds this version knows, plus any other lowercase word: an event type added by a newer app is kept in the log (and
   * uploaded again) instead of dropped as invalid, and replay treats it as a no-op. An older app once dropped `voided` this way.
   */
  type: z.union([z.enum(KNOWN_EVENT_TYPES), z.string().regex(/^[a-z][a-z0-9_]{0,31}$/)]),
  outcome: z.enum(["correct", "partial", "incorrect", "none"]).default("none"),
  /** How sure the grader (on-device model or rules) is of its grade, 0 to 1. It is not the learner's own confidence. */
  confidence: z.number().min(0).max(1).optional(),
  /** Flashcard button pressed on a card_reviewed event: 1 Again, 2 Hard, 3 Good, 4 Easy. */
  rating: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).optional(),
  durationMs: z.number().int().nonnegative().optional(),
  /** Where the AI work behind this event ran (the Kernel's trace target). Absent when no model was involved, or on older events. */
  ranOn: z.enum(["device", "cloud"]).optional(),
  /**
   * On a `voided` event: the id of the event it takes back (a wrong automatic mark, a card the learner did not want). Replay
   * leaves the target out, as if it had never happened; voiding twice is the same as once, and a void of a void is ignored.
   * The voided event stays in the log (it is append-only and syncs like any other).
   */
  voids: z.string().min(1).max(64).optional(),
});
export type StudyEvent = z.infer<typeof StudyEventSchema>;

/** Compare by UTF-16 code unit. Unlike localeCompare, every device gives the same answer. */
function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Total order used for replay, so every device derives the same state. Locale independent. */
export function compareEvents(a: StudyEvent, b: StudyEvent): number {
  return a.ts - b.ts || compareText(a.deviceId, b.deviceId) || compareText(a.id, b.id);
}

/** Merge event lists from several devices: de-duplicate by id, then order deterministically. */
export function mergeEvents(...lists: StudyEvent[][]): StudyEvent[] {
  const byId = new Map<string, StudyEvent>();
  for (const list of lists) for (const event of list) byId.set(event.id, event);
  return [...byId.values()].sort(compareEvents);
}
