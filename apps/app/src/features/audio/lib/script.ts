import { z } from "zod";
import type { Task } from "@learning-os/kernel";
import type { AudioMode } from "@learning-os/schema";
import { AUDIO_MAX_LINES } from "@learning-os/schema";
import narration from "../../../../../../prompts/tutor/audio-narration.json";
import discussion from "../../../../../../prompts/tutor/audio-discussion.json";
import { PromptFileSchema, cleanLine, clip, dataPart, renderTemplate } from "@/kernel/tutor/tutorPrompts";
import { isEnglish } from "@/kernel/tutor/tutorTasks";

/**
 * The script of an audio lesson (MD-299): what is said, written from one concept of a pack, either as one teacher talking or as
 * two teachers talking to each other. It is a Kernel task like any other, so the Kernel decides where it runs: a short section
 * on the device when the model is ready, a long one in the cloud. The words are then read aloud by the `speak` task (see
 * `speech.ts`), once, and the result is shared with every learner: nothing here is per learner.
 */

const WithTemplate = PromptFileSchema.extend({ template: z.string().min(1) });
const NARRATION = WithTemplate.parse(narration);
const DISCUSSION = WithTemplate.parse(discussion);

export const SPEAKERS = { narration: ["Teacher"], discussion: ["Teacher A", "Teacher B"] } as const satisfies Record<AudioMode, readonly string[]>;

export interface ScriptLine {
  speaker: string;
  text: string;
}

export class ScriptError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ScriptError";
  }
}

/** Speaking pace the length target is worked out at. */
export const WORDS_PER_MINUTE = 140;
/** What the device may write for a script (the kind's ceiling in the Kernel), and tokens per spoken word with speaker labels and punctuation. */
const DEVICE_SCRIPT_TOKENS = 900;
const TOKENS_PER_SCRIPT_WORD = 1.8;
export const LENGTHS = { short: 2, standard: 4 } as const;
export type LessonLength = keyof typeof LENGTHS;

/** A source longer than this is written by the cloud: it does not fit the device model's budget with room for the answer. */
export const DEVICE_SOURCE_CHARS = 2_400;
/** Longest source text sent for one lesson. */
export const MAX_SOURCE_CHARS = 8_000;
/** No line is longer than this, so each fits one stretch of speech with room to spare. */
export const MAX_LINE_CHARS = 600;
/** A script shorter than this is not a lesson. */
export const MIN_SCRIPT_WORDS = 40;

export interface ConceptSource {
  title: string;
  summary: string;
  keyPoints?: string[];
  explanations: { simple: string; standard: string; deep: string };
}

/** The text a script is written from: the concept as the pack states it. Nothing is added to it. */
export function sourceTextOf(concept: ConceptSource, length: LessonLength): string {
  const parts = [`${concept.title}`, concept.summary, length === "standard" ? concept.explanations.standard : concept.explanations.simple];
  if (concept.keyPoints?.length) parts.push(`Key points:\n${concept.keyPoints.map((p) => `- ${p}`).join("\n")}`);
  return clip(parts.join("\n\n"), MAX_SOURCE_CHARS);
}

export interface ScriptInput {
  concept: ConceptSource;
  mode: AudioMode;
  language: string;
  length: LessonLength;
  signal?: AbortSignal;
}

/** Write the script. Short sections stay on the device when it is ready; a longer one, or one in another language, goes to the cloud. */
export function scriptTask(input: ScriptInput): Task {
  const source = sourceTextOf(input.concept, input.length);
  const prompt = input.mode === "discussion" ? DISCUSSION : NARRATION;
  const minutes = LENGTHS[input.length];
  const text = renderTemplate(prompt.template, {
    minutes,
    words: minutes * WORDS_PER_MINUTE,
    language: cleanLine(input.language === "en" ? "English" : input.language, 40),
  });
  // The device writes at most 900 tokens (the kind's ceiling). A 4-minute script is about 560 words, which with speaker labels is over
  // that: it was cut off (MAX_TOKENS) on the device, so a script that cannot fit goes to the cloud (found on credits day).
  const tooLongForDevice = minutes * WORDS_PER_MINUTE * TOKENS_PER_SCRIPT_WORD > DEVICE_SCRIPT_TOKENS;
  const long = source.length > DEVICE_SOURCE_CHARS || tooLongForDevice;
  const needs = [...(long ? (["long-output"] as const) : []), ...(isEnglish(input.language) ? [] : (["non-english"] as const))];
  return {
    kind: "audio.script",
    system: prompt.system,
    parts: [{ type: "text", text }, dataPart("CONCEPT", source)],
    maxOutputTokens: prompt.maxOutputTokens ?? 900,
    // The script is written from the text it is given: no reasoning needed, and the model's thinking counts against the output limit (a unit overview ran out of it before the first word).
    thinking: "low",
    // In the cloud thinking still takes its share of the limit, and the script itself is about 800 to 1,500 tokens: room for both (4096 with low thinking wrote a unit overview in about 12 s; 900 and 8192 without a cap ran out before the first word).
    cloudMaxOutputTokens: 4_096,
    // Writing a lesson is not urgent, and offline it waits for the connection rather than failing.
    urgency: "background",
    ...(needs.length ? { needs: [...needs] } : {}),
    signal: input.signal,
  };
}

// ---------------------------------------------------------------- reading what the model wrote

const SPEAKER_LINE = /^\s*(?:[-*#>\s]*)(?:\*\*)?\s*(Teacher\s*[AB])\s*(?:\*\*)?\s*[:\-–—]\s*(?:\*\*)?\s*(.*)$/i;

/** Plain words for speech: no markdown marks, no stage directions, one space between words. */
export function plainSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\[[^\]]{0,60}\]/g, " ") // [pause], [laughs] and the like: the speech model would say them or act on them
    .replace(/\([^)]{0,40}\b(?:laughs|pauses|smiles|sighs)\b[^)]{0,40}\)/gi, " ")
    .replace(/[*_`#>~]+/g, " ")
    .replace(/\p{Extended_Pictographic}/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Cut text longer than `max` at sentence ends (then at spaces), so no line is too long for one stretch of speech. */
export function splitLong(text: string, max = MAX_LINE_CHARS): string[] {
  if (text.length <= max) return [text];
  const out: string[] = [];
  let rest = text;
  while (rest.length > max) {
    const window = rest.slice(0, max);
    const ends = [...window.matchAll(/[.!?।。](?=\s)/g)];
    const at = ends.length ? ends[ends.length - 1]!.index! + 1 : window.lastIndexOf(" ");
    const cut = at > max * 0.4 ? at : max;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}

export const wordCount = (text: string) => (text.match(/\S+/g) ?? []).length;

/**
 * The lines of a script from the model's text. A narration is its paragraphs; a discussion is its "Teacher A:" and
 * "Teacher B:" lines (a line that carries on without a label joins the one before). Throws `ScriptError` when what came back is not
 * a lesson: too short, or a discussion with one voice. The model's text is untrusted, so every line is cleaned and bounded.
 */
export function parseScript(raw: string, mode: AudioMode): ScriptLine[] {
  const lines: ScriptLine[] = [];
  if (mode === "narration") {
    for (const paragraph of raw.split(/\n\s*\n/)) {
      const text = plainSpeech(paragraph);
      if (text) for (const piece of splitLong(text)) lines.push({ speaker: SPEAKERS.narration[0], text: piece });
    }
  } else {
    const turns: ScriptLine[] = [];
    for (const row of raw.split(/\r?\n/)) {
      const match = SPEAKER_LINE.exec(row);
      if (match) {
        const speaker = `Teacher ${match[1]!.slice(-1).toUpperCase()}`;
        turns.push({ speaker, text: match[2]! });
      } else if (turns.length > 0 && row.trim()) {
        turns[turns.length - 1]!.text += ` ${row}`;
      }
    }
    for (const turn of turns) {
      const text = plainSpeech(turn.text);
      if (text) for (const piece of splitLong(text)) lines.push({ speaker: turn.speaker, text: piece });
    }
    if (new Set(lines.map((l) => l.speaker)).size < 2) throw new ScriptError("The conversation has only one speaker.");
  }
  if (lines.length > AUDIO_MAX_LINES) lines.length = AUDIO_MAX_LINES;
  if (wordCount(lines.map((l) => l.text).join(" ")) < MIN_SCRIPT_WORDS) throw new ScriptError("The script is too short to be a lesson.");
  return lines;
}
