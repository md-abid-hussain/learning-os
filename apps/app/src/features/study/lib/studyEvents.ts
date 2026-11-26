const listeners = new Set<(packId: string, source: unknown) => void>();

/** Hear about events written anywhere in this tab, other than by `source`. */
export function onStudyEvent(listener: (packId: string, source: unknown) => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Tell the open screens that the log of `packId` changed (`source` is the writer that already knows, if any). */
export function announceStudyEvent(packId: string, source?: unknown): void {
  for (const listener of listeners) listener(packId, source);
}

/**
 * Events came in from another device (a sync round downloaded them): every open screen that holds one of these packs reloads it,
 * or it keeps showing the old state until the page is reloaded.
 */
export function announceRemoteStudyEvents(packIds: readonly string[]): void {
  for (const id of boundedPackIds(packIds)) announceStudyEvent(id, null);
}

/** At most this many packs are announced or relayed at once: a long list is cut, not turned into a storm of reloads. */
export const MAX_ANNOUNCED_PACKS = 200;

/** Each pack once, at most `MAX_ANNOUNCED_PACKS` of them, strings only. */
export function boundedPackIds(ids: readonly unknown[]): string[] {
  return [...new Set(ids.filter((id): id is string => typeof id === "string" && id.length > 0))].slice(0, MAX_ANNOUNCED_PACKS);
}
