import type { StudyEvent } from "@learning-os/schema";
import type { EventKey } from "./types";

/** Compare two strings by UTF-16 code units. Unlike localeCompare it gives the same answer on every device. */
export function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Total replay order: timestamp, then device id, then event id. Locale independent. */
export function compareKeys(a: EventKey, b: EventKey): number {
  return a.ts - b.ts || compareStrings(a.deviceId, b.deviceId) || compareStrings(a.id, b.id);
}

export function keyOf(event: StudyEvent): EventKey {
  return { ts: event.ts, deviceId: event.deviceId, id: event.id };
}

/**
 * Merge event lists from any number of devices: drop duplicate ids, then sort in replay order.
 * Events with the same id are the same event, so which copy is kept does not matter.
 */
export function mergeEventLists(...lists: readonly (readonly StudyEvent[])[]): StudyEvent[] {
  const byId = new Map<string, StudyEvent>();
  for (const list of lists) for (const event of list) if (!byId.has(event.id)) byId.set(event.id, event);
  return [...byId.values()].sort(compareKeys);
}
