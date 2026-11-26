import { classifyDeviceSpeed, type Trace } from "@learning-os/kernel";
import { storage } from "./storage";

/**
 * How fast this device's model starts answering, measured from warm runs only. The first run after the page loads can
 * be a cold start (the model loading into memory), so it is never a sample. A device is only called slow after
 * several warm runs, and by their median, so one slow answer cannot decide it.
 */

export const SAMPLES_KEY = "learningOs.deviceFirstWord.v1";
export const MAX_SAMPLES = 5;
/** A device is classified (fast or slow) only once it has this many warm samples. */
export const MIN_SAMPLES_TO_CLASSIFY = 3;
/** Long prompts take longer to read before the first word. Only short ones say how fast the device is. */
export const MAX_INPUT_TOKENS_FOR_SAMPLE = 1500;

export type Sample = Pick<Trace, "kind" | "target" | "firstChunkMs" | "inTokensEst" | "fellBack">;

/** Whether this finished run is a speed sample: on the device, streamed, short, and not the first run since load. */
export function isSample(trace: Sample, warm: boolean): trace is Sample & { firstChunkMs: number } {
  return (
    warm &&
    trace.kind !== "warmup" &&
    trace.target === "device" &&
    !trace.fellBack &&
    trace.firstChunkMs !== null &&
    trace.inTokensEst <= MAX_INPUT_TOKENS_FOR_SAMPLE
  );
}

/** Add a sample, keeping the most recent `MAX_SAMPLES`. */
export function addSample(samples: readonly number[], ms: number): number[] {
  return [...samples, ms].slice(-MAX_SAMPLES);
}

/** The typical first-word time: the median of the samples, or null with none. */
export function typicalFirstWordMs(samples: readonly number[]): number | null {
  if (samples.length === 0) return null;
  const sorted = [...samples].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** The Kernel's `deviceSpeed`: unknown until enough warm runs, then fast or slow by the median. */
export function speedOf(samples: readonly number[]): "fast" | "slow" | "unknown" {
  const typical = typicalFirstWordMs(samples);
  return typical === null || samples.length < MIN_SAMPLES_TO_CLASSIFY ? "unknown" : classifyDeviceSpeed(typical);
}

export function parseSamples(raw: string | null): number[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value.filter((n): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0).slice(-MAX_SAMPLES) : [];
  } catch {
    return [];
  }
}

/** Speed belongs to the device, not the person, so it is kept across sign-out. */
export const loadSamples = () => parseSamples(storage.get(SAMPLES_KEY));
export const saveSamples = (samples: readonly number[]) => storage.set(SAMPLES_KEY, JSON.stringify(samples));

/** The warm-up guard: only a ready model (never a download), once per page load, off phones, when the Kernel exists. */
export function shouldWarmUp(g: { device: string; isPhone: boolean; alreadyScheduled: boolean; kernelReady: boolean }): boolean {
  return g.device === "ready" && !g.isPhone && !g.alreadyScheduled && g.kernelReady;
}

/** "Typical first word about 2.9 s on this device", or null before any warm run. The number is a median of warm answers, never the cold start. */
export function firstWordSentence(ms: number | null): string | null {
  return ms === null ? null : `Typical first word about ${(ms / 1000).toFixed(1)} s on this device`;
}

/** The first answer after the app opened, shown apart from the typical one: it includes the model loading into memory. */
export function coldStartSentence(ms: number | null): string | null {
  return ms === null ? null : `First answer after opening the app: ${(ms / 1000).toFixed(1)} s, while the model loaded.`;
}
