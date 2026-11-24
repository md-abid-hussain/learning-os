import { z } from "zod";
import type { Kernel, Task, Trace } from "@learning-os/kernel";
import transcribe from "../../../../../../prompts/tutor/transcribe.json";
import cleanup from "../../../../../../prompts/tutor/dictation-cleanup.json";
import { PromptFileSchema, clip, dataPart } from "@/kernel/tutor/tutorPrompts";
import { isEnglish } from "@/kernel/tutor/tutorTasks";

/**
 * Smart dictation (S5.2, ADR-008). Two Kernel tasks in a row: the recording is transcribed by `transcribe` (cloud only: it is
 * the one place that takes audio through Firebase AI Logic), then the words are tidied by `cleanup` (device first, with the
 * pack's vocabulary). The browser's own speech recognition is not used. Offline, the `transcribe` task waits in the Kernel's
 * queue, which keeps it on this device, so a recording is never lost.
 */

const WithTemplate = PromptFileSchema.extend({ template: z.string().min(1) });
const TRANSCRIBE = WithTemplate.parse(transcribe);
const CLEANUP = WithTemplate.parse(cleanup);

export interface Recording {
  /** The recorder's type with any codec suffix removed, for example `audio/webm`. */
  mimeType: `audio/${string}`;
  base64: string;
  durationMs: number;
}

/** A recording longer than this is not sent: the cloud's audio input and the queue are sized for speech, not lectures. */
export const MAX_RECORDING_MS = 5 * 60_000;

export const baseMime = (mime: string): `audio/${string}` => {
  const base = mime.split(";")[0]!.trim().toLowerCase();
  return (base.startsWith("audio/") ? base : "audio/webm") as `audio/${string}`;
};

export function transcribeTask(recording: Pick<Recording, "mimeType" | "base64">, options: { signal?: AbortSignal } = {}): Task {
  return {
    kind: "transcribe",
    system: TRANSCRIBE.system,
    parts: [
      { type: "text", text: TRANSCRIBE.template },
      { type: "file", mimeType: recording.mimeType, base64: recording.base64 },
    ],
    maxOutputTokens: TRANSCRIBE.maxOutputTokens ?? 1500,
    // Offline it waits in the queue (and survives a reload) instead of failing: the recording is not lost.
    queueIfOffline: true,
    signal: options.signal,
  };
}

export interface CleanupInput {
  transcript: string;
  /** Subject words from the open pack, spelled as the pack spells them. */
  vocabulary: readonly string[];
  language: string;
  signal?: AbortSignal;
}

export const VOCABULARY_LIMIT_CHARS = 600;

export function cleanupTask(input: CleanupInput): Task {
  return {
    kind: "cleanup",
    system: CLEANUP.system,
    parts: [
      { type: "text", text: CLEANUP.template },
      dataPart("TRANSCRIPT", input.transcript),
      dataPart("WORDS", clip(input.vocabulary.join(", ") || "(none)", VOCABULARY_LIMIT_CHARS)),
    ],
    maxOutputTokens: CLEANUP.maxOutputTokens ?? 700,
    // Tidying is a nicety: if nothing can do it now, the transcribed words are kept and no job waits for it.
    queueIfOffline: false,
    signal: input.signal,
    ...(isEnglish(input.language) ? {} : { needs: ["non-english" as const] }),
  };
}

/** The subject words of a pack: its concept titles, for the clean-up step to spell as written. */
export function vocabularyOf(titles: readonly string[]): string[] {
  return [...new Set(titles.map((t) => t.replace(/\s+/g, " ").trim()).filter(Boolean))].slice(0, 60);
}

/** Model text with code fences and "Transcript:" style labels removed, and wrapping quotes taken off. */
export function plainText(text: string): string {
  return text
    .replace(/^```[a-z]*\s*|\s*```$/gi, "")
    .replace(/^\s*(?:transcript|tidied text|clean text|text)\s*:\s*/i, "")
    .replace(/^["“](.*)["”]$/s, "$1")
    .trim();
}

/**
 * A tidy that adds a lot of text, or removes nearly all of it, is not a tidy: keep the transcribed words instead. Clean-up
 * may drop fillers and repeats, so shorter is fine, but never much longer.
 */
export function acceptableCleanup(raw: string, clean: string): boolean {
  if (clean.length === 0) return false;
  if (clean.length > raw.length * 1.3 + 40) return false;
  return clean.length >= Math.min(raw.length * 0.25, 20);
}

export interface TidyResult {
  text: string;
  /** False when the transcribed words are kept because clean-up could not run or its answer was unusable. */
  cleaned: boolean;
  /** The clean-up run. Null when it did not run. */
  trace: Trace | null;
}

/** Step two: tidy the transcribed words, on the device when it can. Never throws; the words as spoken are the fallback. */
export async function tidyTranscript(kernel: Kernel, input: CleanupInput): Promise<TidyResult> {
  const raw = input.transcript.trim();
  if (!raw) return { text: "", cleaned: false, trace: null };
  try {
    const result = await kernel.run(cleanupTask({ ...input, transcript: raw }));
    if (result.status === "queued") return { text: raw, cleaned: false, trace: null };
    const text = plainText(result.text);
    return acceptableCleanup(raw, text) ? { text, cleaned: true, trace: result.trace } : { text: raw, cleaned: false, trace: result.trace };
  } catch {
    // Offline with no model, allowance used up, or a failed run: the words stay as spoken.
    return { text: raw, cleaned: false, trace: null };
  }
}

export type DictationOutcome =
  | { status: "done"; raw: string; text: string; cleaned: boolean; transcribeTrace: Trace; cleanTrace: Trace | null }
  /** No connection: the recording waits in the Kernel's queue on this device and is transcribed when it returns. */
  | { status: "queued"; jobId: string }
  /** The recording had no words in it. */
  | { status: "empty" };

export interface DictateOptions {
  vocabulary: readonly string[];
  language: string;
  signal?: AbortSignal;
}

/**
 * Transcribe a recording and tidy it. Throws `KernelError` when the cloud cannot be used at all (allowance used up, or a
 * device-only workspace): nothing is sent then. Offline it queues instead of throwing.
 */
export async function dictate(kernel: Kernel, recording: Recording, options: DictateOptions): Promise<DictationOutcome> {
  const first = await kernel.run(transcribeTask(recording, { signal: options.signal }));
  if (first.status === "queued") return { status: "queued", jobId: first.jobId };
  return finishTranscript(kernel, plainText(first.text), first.trace, options);
}

/** Step two on its own: for a transcript that arrived later, from a recording that waited in the queue. */
export async function finishTranscript(kernel: Kernel, raw: string, transcribeTrace: Trace, options: DictateOptions): Promise<DictationOutcome> {
  if (!raw) return { status: "empty" };
  const tidy = await tidyTranscript(kernel, { transcript: raw, vocabulary: options.vocabulary, language: options.language, signal: options.signal });
  return { status: "done", raw, text: tidy.text, cleaned: tidy.cleaned, transcribeTrace, cleanTrace: tidy.trace };
}

/** Put dictated words into a field's text: after what is there, with one space between, never replacing it. */
export function insertDictated(existing: string, dictated: string): string {
  const add = dictated.trim();
  if (!add) return existing;
  if (!existing.trim()) return add;
  return /\s$/.test(existing) ? `${existing}${add}` : `${existing} ${add}`;
}
