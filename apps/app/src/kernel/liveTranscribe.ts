import type { Kernel, Task, Trace } from "@learning-os/kernel";
import { z } from "zod";
import transcribe from "../../../../prompts/tutor/transcribe.json";
import { PromptFileSchema } from "@/kernel/tutor/tutorPrompts";

/**
 * Live dictation (C2, ADR-008 amendment of Nov 28): words appear in the box while the learner speaks. The recording is cut into
 * pieces of a few seconds; each piece is its own Kernel task of kind `live.transcribe` (cloud only, traced like any call) and
 * its words are put in place in order as they come back. The Live API of Firebase AI Logic was tried first and is refused
 * on a project with App Check enforced (its socket carries no App Check token), so this is how "live" works here.
 *
 * Pieces never wait in the offline queue: a piece that cannot be transcribed now is simply missing, and the caller falls back to
 * transcribing the whole recording when it stops.
 */

const TRANSCRIBE = PromptFileSchema.extend({ template: z.string().min(1) }).parse(transcribe);

export interface AudioPiece {
  mimeType: `audio/${string}`;
  base64: string;
}

export function liveTranscribeTask(piece: AudioPiece, options: { signal?: AbortSignal } = {}): Task {
  return {
    kind: "live.transcribe",
    system: TRANSCRIBE.system,
    parts: [
      { type: "text", text: `${TRANSCRIBE.template}\n\nThis is a few seconds cut from a longer recording: a word at the very start or end may be cut off. Write only the words you can hear.` },
      { type: "file", mimeType: piece.mimeType, base64: piece.base64 },
    ],
    maxOutputTokens: 400,
    // The model thinks before it writes and that counts against the limit: keep it low, with room for both.
    thinking: "low",
    cloudMaxOutputTokens: 1_024,
    // Speed matters more than depth here: the fast cloud model writes a few seconds of speech in about a second.
    cloudTier: "fast",
    urgency: "interactive",
    queueIfOffline: false,
    signal: options.signal,
  };
}

/** Model text with fences, labels and wrapping quotes taken off. */
export function pieceText(text: string): string {
  return text
    .replace(/^```[a-z]*\s*|\s*```$/gi, "")
    .replace(/^\s*(?:transcript|text)\s*:\s*/i, "")
    .replace(/^["“](.*)["”]$/s, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/** The pieces joined in order, stopping at the first one still being transcribed (so words never appear out of order). */
export function joinPieces(pieces: readonly (string | null | undefined)[]): string {
  const out: string[] = [];
  for (const piece of pieces) {
    if (piece === undefined) break;
    if (piece) out.push(piece);
  }
  return out.join(" ").replace(/\s+([,.;:!?])/g, "$1").trim();
}

export interface LiveResult {
  text: string;
  /** True when every piece was transcribed; false when one failed or was refused (the caller then transcribes the whole recording). */
  complete: boolean;
  traces: Trace[];
}

/**
 * One live transcript: `add` each piece as it is recorded, `onText` hears the words so far (in order), `finish` waits for the
 * pieces still out and gives the whole text.
 */
export function createLiveTranscript(kernel: Kernel, onText: (text: string) => void, options: { signal?: AbortSignal } = {}) {
  /** undefined: still out. null: failed or empty. string: its words. */
  const pieces: (string | null | undefined)[] = [];
  const running: Promise<void>[] = [];
  const traces: Trace[] = [];
  let failed = false;
  let last = "";

  const emit = () => {
    const text = joinPieces(pieces);
    if (text !== last) {
      last = text;
      onText(text);
    }
  };

  function add(piece: AudioPiece) {
    const index = pieces.length;
    pieces.push(undefined);
    const work = (async () => {
      try {
        const result = await kernel.run(liveTranscribeTask(piece, options));
        if (result.status !== "done") {
          failed = true;
          pieces[index] = null;
        } else {
          traces.push(result.trace);
          pieces[index] = pieceText(result.text) || null;
        }
      } catch {
        failed = true;
        pieces[index] = null;
      }
      emit();
    })();
    running.push(work);
  }

  async function finish(): Promise<LiveResult> {
    await Promise.all(running);
    return { text: joinPieces(pieces), complete: !failed, traces };
  }

  return { add, finish, text: () => joinPieces(pieces) };
}

export type LiveTranscript = ReturnType<typeof createLiveTranscript>;
