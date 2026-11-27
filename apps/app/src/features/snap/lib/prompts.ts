import type { Part } from "@learning-os/kernel";
import { z } from "zod";
import verify from "../../../../../../prompts/pack-builder/verify.json";
import read from "../../../../../../prompts/tutor/snap-read.json";
import hint from "../../../../../../prompts/tutor/snap-hint.json";
import solve from "../../../../../../prompts/tutor/snap-solve.json";
import { COMMON, PromptFileSchema, cleanLine, clip, dataPart, renderTemplate } from "@/kernel/tutor/tutorPrompts";

/**
 * Snap & Solve prompts. Like the other tutor prompts they are data (`prompts/tutor/snap-*.json`), and the learner's question
 * is always attached as a delimited data block, never put into the instructions. The independent check reuses the Pack
 * Builder's own `pack.verify` prompt.
 */

const READ = PromptFileSchema.extend({ template: z.string().min(1) }).parse(read);
const HINT = PromptFileSchema.extend({ template: z.string().min(1), rungGuides: z.array(z.string().min(1)).min(1) }).parse(hint);
const SOLVE = PromptFileSchema.extend({ template: z.string().min(1) }).parse(solve);
const VERIFY = PromptFileSchema.extend({ template: z.string().min(1) }).parse(verify);

/** At most this many hints before "Hints stop before the answer". */
export const MAX_HINTS = 3;
export const SNAP_LIMITS = { question: 2_400, earlier: 1_200, maxWords: 45 } as const;

export interface BuiltPrompt {
  system: string;
  parts: Part[];
  maxOutputTokens: number;
  /** A higher limit for a cloud run, which spends part of it thinking before the first word. */
  cloudMaxOutputTokens?: number;
  thinking?: "low";
}

/**
 * The reading step's limits. A thinking model spends part of the output limit before it writes; with the old 120-token cap
 * that was often all of it, the reply came back empty, and the learner was told the photo was not clear.
 */
export const READ_LIMITS = { device: 600, cloud: 2_048 } as const;

const system = (file: { system: string }) => `${COMMON.system}\n\n${file.system}`;

/** The reading step: the photo plus the instruction. The only step that carries an image. */
export function buildRead(image: { mimeType: "image/png" | "image/jpeg"; base64: string }): BuiltPrompt {
  return {
    system: system(READ),
    parts: [{ type: "text", text: READ.template }, { type: "image", mimeType: image.mimeType, base64: image.base64 }],
    maxOutputTokens: READ.maxOutputTokens ?? READ_LIMITS.device,
    cloudMaxOutputTokens: READ_LIMITS.cloud,
    thinking: "low",
  };
}

export function buildSnapHint(input: { question: string; earlier: readonly string[]; rung: number; extra?: string }): BuiltPrompt {
  const rung = Math.min(Math.max(input.rung, 1), MAX_HINTS);
  const guide = HINT.rungGuides[Math.min(rung, HINT.rungGuides.length) - 1]!;
  const text = renderTemplate(HINT.template, { rung, total: MAX_HINTS, rungGuide: guide, maxWords: SNAP_LIMITS.maxWords });
  const earlier = input.earlier.length ? input.earlier.map((h, i) => `${i + 1}. ${h}`).join("\n") : "(none)";
  return {
    system: system(HINT),
    parts: [
      { type: "text", text: input.extra ? `${text}\n${cleanLine(input.extra, 200)}` : text },
      dataPart("QUESTION", clip(input.question, SNAP_LIMITS.question)),
      dataPart("EARLIER HINTS", clip(earlier, SNAP_LIMITS.earlier)),
    ],
    maxOutputTokens: HINT.maxOutputTokens ?? 120,
    // In the cloud the model thinks before it writes, and that counts against the limit: room for both, thinking held low.
    cloudMaxOutputTokens: 1_024,
    thinking: "low",
  };
}

export function buildSolve(question: string): BuiltPrompt {
  return {
    system: system(SOLVE),
    parts: [{ type: "text", text: SOLVE.template }, dataPart("QUESTION", clip(question, SNAP_LIMITS.question))],
    maxOutputTokens: SOLVE.maxOutputTokens ?? 2048,
  };
}

/** The Pack Builder's verify prompt, with the question attached as data. */
export function buildVerify(question: string): BuiltPrompt {
  return {
    system: system(VERIFY),
    parts: [
      { type: "text", text: renderTemplate(VERIFY.template, { stem: "the one in the DATA block marked QUESTION.", options: "" }) },
      dataPart("QUESTION", clip(question, SNAP_LIMITS.question)),
    ],
    maxOutputTokens: VERIFY.maxOutputTokens ?? 2048,
  };
}
