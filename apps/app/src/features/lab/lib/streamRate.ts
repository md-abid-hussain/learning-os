import type { Trace } from "@learning-os/kernel";

/**
 * Shortest time between the first and the last chunk that still gives a meaningful rate. An answer that arrives in one piece
 * (or in two chunks a few milliseconds apart) has almost no streaming time, and dividing its tokens by that gap would print
 * tens of thousands of tokens per second.
 */
export const MIN_STREAM_MS = 200;

/** Output tokens per second while the answer streamed, or null when there was too little streaming to measure. */
export function streamRate(t: Pick<Trace, "firstChunkMs" | "latencyMs" | "outTokensEst">): number | null {
  if (t.firstChunkMs === null || !(t.outTokensEst > 0)) return null;
  const streamMs = t.latencyMs - t.firstChunkMs;
  if (!(streamMs >= MIN_STREAM_MS)) return null;
  return t.outTokensEst / (streamMs / 1000);
}
