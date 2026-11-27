import type { Task } from "@learning-os/kernel";
import type { AudioLine, AudioMode } from "@learning-os/schema";
import type { ScriptLine } from "./script";
import { MAX_LINE_CHARS } from "./script";

/**
 * Speaking a script (MD-299). The speech model takes a bounded amount of text per call, so a script is cut into stretches of
 * consecutive lines, each spoken by one `speak` task; the pieces of speech are then joined, with a short pause between them,
 * into one lesson. The model gives no timestamps, so where each line starts is worked out from the length of the stretch it is
 * in: exact at the start of every stretch, an estimate (by the share of its words) inside one.
 */

/** Most characters of script in one call. */
export const SEGMENT_CHARS = 1_800;
/** Silence between two stretches, in milliseconds. */
export const SEGMENT_GAP_MS = 350;

/** The voices: one for a narration, two for a discussion. Names are the speech model's prebuilt voices. */
export const VOICES: Record<AudioMode, { speaker?: string; voice: string }[]> = {
  narration: [{ voice: "Kore" }],
  discussion: [
    { speaker: "Teacher A", voice: "Kore" },
    { speaker: "Teacher B", voice: "Puck" },
  ],
};

export interface Segment {
  /** Indexes into the script's lines. */
  first: number;
  count: number;
  /** The same lines as separate turns: a multi-speaker voice needs the speaker on every part, not "Name:" inside one text. */
  turns: { speaker: string; text: string }[];
  /** What is sent to the speech model: a short direction, then the words. */
  text: string;
}

const NARRATION_DIRECTION = "Read this aloud as a warm, clear teacher, at an unhurried pace, with natural pauses between paragraphs:";
/** Delivery for each turn of a conversation (the speech model takes it per turn, not as a leading instruction). */
const DISCUSSION_STYLE = "warm and natural, at an unhurried pace";
const DISCUSSION_DIRECTION = "Read this conversation between two teachers aloud, in a warm, natural voice, at an unhurried pace:";

export function segmentText(lines: readonly ScriptLine[], mode: AudioMode): string {
  const body = mode === "discussion" ? lines.map((l) => `${l.speaker}: ${l.text}`).join("\n") : lines.map((l) => l.text).join("\n\n");
  return `${mode === "discussion" ? DISCUSSION_DIRECTION : NARRATION_DIRECTION}\n\n${body}`;
}

/** Cut a script into stretches of whole lines that stay under `maxChars` each. A line is never split across two stretches. */
export function planSegments(lines: readonly ScriptLine[], mode: AudioMode, maxChars = SEGMENT_CHARS): Segment[] {
  const segments: Segment[] = [];
  let first = 0;
  let chars = 0;
  const close = (end: number) => {
    if (end > first) segments.push({ first, count: end - first, text: segmentText(lines.slice(first, end), mode), turns: lines.slice(first, end).map((l) => ({ speaker: l.speaker, text: l.text })) });
    first = end;
    chars = 0;
  };
  lines.forEach((line, i) => {
    const size = Math.min(line.text.length, MAX_LINE_CHARS) + line.speaker.length + 4;
    if (chars > 0 && chars + size > maxChars) close(i);
    chars += size;
  });
  close(lines.length);
  return segments;
}

export interface SpeakInput {
  text: string;
  /** A discussion's turns, one part each with its speaker; when given, `text` is not sent. */
  turns?: { speaker: string; text: string }[];
  mode: AudioMode;
  /** BCP-47 language of the script, for the voice's accent. */
  languageCode?: string;
  signal?: AbortSignal;
}

/** One stretch of speech as a Kernel task: cloud only, and it waits for a connection rather than failing offline. */
export function speakTask(input: SpeakInput): Task {
  return {
    kind: "speak",
    parts:
      input.mode === "discussion" && input.turns?.length
        ? input.turns.map((t) => ({ type: "text" as const, text: t.text, speechMetadata: { speaker: t.speaker, style: DISCUSSION_STYLE } }))
        : [{ type: "text", text: input.text }],
    speech: { voices: VOICES[input.mode], ...(input.languageCode ? { languageCode: input.languageCode } : {}) },
    urgency: "background",
    // The text is a script that is about to be shared, not private input, so it may go to the cloud like any other pack text.
    queueIfOffline: false,
    signal: input.signal,
  };
}

/** The transcript with each line's start time. `startsMs` and `durationsMs` are per stretch, in the order of `segments`. */
export function lineTimings(lines: readonly ScriptLine[], segments: readonly Segment[], startsMs: readonly number[], durationsMs: readonly number[]): AudioLine[] {
  const out: AudioLine[] = [];
  segments.forEach((segment, s) => {
    const mine = lines.slice(segment.first, segment.first + segment.count);
    // Words, not characters: speech time follows the words, and scripts in other writing systems have few spaces but short words.
    const weights = mine.map((l) => Math.max(1, (l.text.match(/\S+/g) ?? []).length));
    const total = weights.reduce((n, w) => n + w, 0);
    let before = 0;
    mine.forEach((line, i) => {
      out.push({ speaker: line.speaker, text: line.text, startMs: Math.round(startsMs[s]! + (durationsMs[s]! * before) / total) });
      before += weights[i]!;
    });
  });
  return out;
}

/** The line being spoken at `ms`: the last one that has started. */
export function lineAt(lines: readonly { startMs: number }[], ms: number): number {
  let lo = 0;
  let hi = lines.length - 1;
  let found = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid]!.startMs <= ms) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}
