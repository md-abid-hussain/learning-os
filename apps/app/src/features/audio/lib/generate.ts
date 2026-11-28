import { KernelError, type DoneResult, type Kernel, type RunResult, type Task } from "@learning-os/kernel";
import { AUDIO_MAX_CHUNKS, AUDIO_MAX_DURATION_MS, type AudioMode } from "@learning-os/schema";
import { AudioChunkError, splitAudio } from "./chunks";
import { EncoderUnavailableError, type SpeechEncoder } from "./encode";
import { SpeechFormatError, decodeSpeech, durationMsOf, joinPcm, type Pcm } from "./pcm";
import { ScriptError, parseScript, scriptTask, type ConceptSource, type LessonLength, type ScriptLine } from "./script";
import { SEGMENT_GAP_MS, lineTimings, planSegments, speakTask } from "./speech";
import type { AudioStore, LessonMeta } from "./store";

/**
 * Making one audio lesson (MD-299): script, speech, compression, saving. Every model call is a Kernel task, so routing, pacing,
 * retries, the cloud allowance and the usage report apply as for any other work. The pieces that need a browser (the Opus
 * encoder) and the ones that need a server (sharing) are passed in, so this runs in tests with a fake model adapter.
 */

export type AudioErrorCode =
  | "offline"
  | "device-only"
  | "limit"
  | "tts-unavailable"
  /** The voice model refused the request itself (HTTP 400): not the network, not the allowance. */
  | "tts-rejected"
  | "tts-busy"
  | "script"
  | "encoder"
  | "too-long"
  | "stopped"
  | "failed";

export class AudioGenerationError extends Error {
  constructor(
    readonly code: AudioErrorCode,
    options?: { cause?: unknown },
  ) {
    super(code, options);
    this.name = "AudioGenerationError";
  }
}

/** What the person sees for each failure. The model's or the server's own text never reaches the screen. */
export const AUDIO_MESSAGE: Record<AudioErrorCode, string> = {
  offline: "Making an audio lesson needs a connection. Try again when you're back online.",
  "device-only": "This workspace keeps work on the device, and audio lessons are made in the cloud, so they can't be made here.",
  limit: "This workspace has used today's cloud allowance, so no new audio lessons can be made until tomorrow.",
  "tts-unavailable": "The voice model isn't available to this project right now (it may not be on the free plan yet). The pack still works without audio. Try again later.",
  "tts-rejected": "The voice model turned down this request. Try the narrated kind.",
  "tts-busy": "The AI service is busy or over its free limit. Wait a few minutes and try again.",
  script: "We couldn't write a usable script for this concept. Try again, or choose the other kind of lesson.",
  encoder: "This browser can't compress audio, so the lesson can't be saved. Try a recent Chrome, Edge or Safari.",
  "too-long": "This lesson came out longer than one lesson can be. Choose the shorter length.",
  stopped: "Stopped.",
  failed: "Something went wrong while making the lesson. Nothing was saved. Try again.",
};

export const messageForAudio = (error: unknown): string => AUDIO_MESSAGE[error instanceof AudioGenerationError ? error.code : "failed"];

const statusOf = (error: unknown): number | undefined => {
  const status = typeof error === "object" && error !== null ? (error as { status?: unknown }).status : undefined;
  if (typeof status === "number") return status;
  const text = error instanceof Error ? error.message : "";
  const match = /\b(4\d\d|5\d\d)\b/.exec(text);
  return match ? Number(match[1]) : undefined;
};

/** Failures of the speech call, sorted by what the person can do about them. */
export function classifySpeechFailure(error: unknown): AudioErrorCode {
  if (error instanceof DOMException && error.name === "AbortError") return "stopped";
  if (error instanceof Error && error.name === "AbortError") return "stopped";
  if (error instanceof KernelError) return kernelCode(error);
  const status = statusOf(error);
  const text = error instanceof Error ? error.message.toLowerCase() : "";
  if (status === 429 || /quota|resource.?exhausted|rate.?limit|too many/.test(text)) return "tts-busy";
  // A 400 is the request itself being refused (for example a two-voice request the model would not take): say that, not "unavailable".
  if (status === 400 || /invalid.?argument|must specify/.test(text)) return "tts-rejected";
  if (status === 403 || status === 404 || /not found|not supported|permission|billing|not enabled|unavailable.*model|no audio/.test(text)) return "tts-unavailable";
  if (status === 503 || /fetch|network|offline/.test(text)) return "offline";
  return "failed";
}

function kernelCode(error: KernelError): AudioErrorCode {
  switch (error.code) {
    case "NEEDS_CLOUD_BUT_DEVICE_ONLY":
      return "device-only";
    case "CLOUD_LIMIT_REACHED":
      return "limit";
    default:
      return "offline";
  }
}

export type GenerateStep =
  | { name: "checking" }
  | { name: "script" }
  | { name: "speech"; done: number; of: number }
  | { name: "compressing"; fraction: number }
  | { name: "saving" };

export interface GenerateDeps {
  kernel: Kernel;
  encode: SpeechEncoder;
  /** Whether the browser can compress audio at all, asked before any model call is paid for. */
  canEncode: () => Promise<boolean>;
  store: AudioStore;
  now?: () => number;
  newId?: () => string;
}

export interface GenerateInput {
  workspaceId: string;
  packId: string;
  packVersion: number;
  conceptId: string;
  concept: ConceptSource;
  mode: AudioMode;
  length: LessonLength;
  language: string;
  signal?: AbortSignal;
  onStep?: (step: GenerateStep) => void;
}

export interface GenerateResult {
  meta: LessonMeta;
  file: Uint8Array;
  /** Where the script was written, for the "ran on" label. */
  scriptRanOn: "device" | "cloud";
  speechCalls: number;
}

const newLessonId = () => `l${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

/** Run a task; a task that was queued (offline) or refused is an error here, because a lesson is made while the person waits. */
async function runNow(kernel: Kernel, task: Task, signal: AbortSignal | undefined, stage: "script" | "speech"): Promise<DoneResult> {
  if (signal?.aborted) throw new AudioGenerationError("stopped");
  let result: RunResult;
  try {
    result = await kernel.run(task);
  } catch (error) {
    if (error instanceof AudioGenerationError) throw error;
    const code = classifySpeechFailure(error);
    // A refusal from the script's model is not the voice model's: only the speech call can say the voice is unavailable.
    throw new AudioGenerationError(stage === "script" && (code === "tts-unavailable" || code === "tts-rejected") ? "failed" : code, { cause: error });
  }
  if (result.status === "queued") {
    await kernel.cancel(result.jobId);
    throw new AudioGenerationError("offline");
  }
  return result;
}

/** Make a lesson: write the script, speak it, compress it, and save it on this device. Throws `AudioGenerationError`. */
export async function generateLesson(deps: GenerateDeps, input: GenerateInput): Promise<GenerateResult> {
  const { kernel, store } = deps;
  const now = deps.now ?? Date.now;
  input.onStep?.({ name: "checking" });
  // A browser that cannot compress would make the cloud calls for nothing, so find out first.
  if (!(await deps.canEncode())) throw new AudioGenerationError("encoder");

  // 1. The script. If the device wrote something unusable, the cloud tries once.
  input.onStep?.({ name: "script" });
  const base = scriptTask({ concept: input.concept, mode: input.mode, language: input.language, length: input.length, signal: input.signal });
  let lines: ScriptLine[];
  let scriptRanOn: "device" | "cloud";
  const first = await runNow(kernel, base, input.signal, "script");
  try {
    lines = parseScript(first.text, input.mode);
    scriptRanOn = first.trace.target;
  } catch (error) {
    if (!(error instanceof ScriptError) || first.trace.target === "cloud") throw new AudioGenerationError("script", { cause: error });
    const second = await runNow(kernel, { ...base, needs: [...(base.needs ?? []), "long-output"] }, input.signal, "script");
    try {
      lines = parseScript(second.text, input.mode);
      scriptRanOn = second.trace.target;
    } catch (again) {
      throw new AudioGenerationError("script", { cause: again });
    }
  }

  // 2. The speech, one stretch at a time.
  const segments = planSegments(lines, input.mode);
  const pieces: Pcm[] = [];
  for (const [i, segment] of segments.entries()) {
    input.onStep?.({ name: "speech", done: i, of: segments.length });
    const done = await runNow(kernel, speakTask({ text: segment.text, mode: input.mode, languageCode: languageCodeOf(input.language), signal: input.signal }), input.signal, "speech");
    if (!done.audio) throw new AudioGenerationError("tts-unavailable");
    try {
      pieces.push(decodeSpeech(done.audio));
    } catch (error) {
      if (error instanceof SpeechFormatError) throw new AudioGenerationError("failed", { cause: error });
      throw error;
    }
  }
  input.onStep?.({ name: "speech", done: segments.length, of: segments.length });

  const joined = joinPcm(pieces, SEGMENT_GAP_MS);
  if (joined.durationMs > AUDIO_MAX_DURATION_MS) throw new AudioGenerationError("too-long");
  const timed = lineTimings(lines, segments, joined.startsMs, pieces.map(durationMsOf));

  // 3. Compress and cut into pieces small enough for Firestore.
  input.onStep?.({ name: "compressing", fraction: 0 });
  let file: Uint8Array;
  try {
    ({ file } = await deps.encode(joined.pcm, (fraction) => input.onStep?.({ name: "compressing", fraction })));
  } catch (error) {
    throw new AudioGenerationError(error instanceof EncoderUnavailableError ? "encoder" : "failed", { cause: error });
  }
  let checksum: string;
  try {
    const split = await splitAudio(file);
    if (split.pieces.length > AUDIO_MAX_CHUNKS) throw new AudioChunkError("too-long", "too long");
    checksum = split.checksum;
  } catch (error) {
    throw new AudioGenerationError(error instanceof AudioChunkError && error.code === "too-long" ? "too-long" : "failed", { cause: error });
  }

  // 4. Keep it on this device. Sharing with the workspace is a separate step, so a lesson is never lost to a failed upload.
  input.onStep?.({ name: "saving" });
  const suffix = input.mode === "discussion" ? "a two-teacher discussion" : "a narrated lesson";
  const meta: LessonMeta = {
    workspaceId: input.workspaceId,
    packId: input.packId,
    lessonId: (deps.newId ?? newLessonId)(),
    conceptId: input.conceptId,
    packVersion: input.packVersion,
    mode: input.mode,
    title: `${input.concept.title}: ${suffix}`.slice(0, 120),
    lines: timed,
    durationMs: joined.durationMs,
    bytes: file.length,
    checksum,
    createdAt: now(),
    localOnly: true,
  };
  await store.put(meta, file);
  return { meta, file, scriptRanOn, speechCalls: segments.length };
}

/** A BCP-47 tag for the voice: "en" becomes "en-US", and anything that does not look like a language tag is left out. */
export function languageCodeOf(language: string): string | undefined {
  const tag = language.trim();
  if (!/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/i.test(tag)) return undefined;
  return tag.toLowerCase() === "en" ? "en-US" : tag;
}
