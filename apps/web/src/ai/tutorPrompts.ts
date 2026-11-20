import type { Part } from "@learning-os/kernel";
import { z } from "zod";
import common from "../../../../prompts/tutor/common.json";
import explain from "../../../../prompts/tutor/explain.json";

/**
 * Tutor prompts are data (ADR-005): `prompts/tutor/*.json` is the source of truth and nothing here hard-codes prompt text.
 * Pack text and the learner's words are always attached as separate delimited data parts, never put into the
 * instructions (system design 3.7), and each prompt is sized to fit the on-device model's input budget.
 */

export const PromptFileSchema = z.object({
  id: z.string().min(1),
  version: z.number().int().positive(),
  system: z.string().min(1),
  template: z.string().min(1).optional(),
  maxOutputTokens: z.number().int().positive().optional(),
});
export type PromptFile = z.infer<typeof PromptFileSchema>;

const ExplainFileSchema = PromptFileSchema.extend({
  template: z.string().min(1),
  variants: z.record(z.string(), z.string().min(1)),
  /** Added when the learner asks for another one, with the earlier answer attached as data. */
  anotherNote: z.string().min(1),
});

export const COMMON = PromptFileSchema.parse(common);
export const EXPLAIN = ExplainFileSchema.parse(explain);

export const EXPLAIN_VARIANTS = ["simpler", "example", "step-by-step", "analogy"] as const;
export type ExplainVariant = (typeof EXPLAIN_VARIANTS)[number];

/** What the learner sees on the buttons and in the overline. */
export const VARIANT_LABEL: Record<ExplainVariant, string> = {
  simpler: "Simpler",
  example: "Example",
  "step-by-step": "Step by step",
  analogy: "Analogy",
};
/** "Another example", "Another analogy", "Another step-by-step". */
export const VARIANT_ANOTHER: Record<ExplainVariant, string> = {
  simpler: "Simpler",
  example: "Another example",
  "step-by-step": "Another step-by-step",
  analogy: "Another analogy",
};

export class PromptError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PromptError";
  }
}

/** Fill `{{name}}` slots. A slot with no value is a bug in the caller, so it throws instead of leaving it blank. */
export function renderTemplate(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_match, name: string) => {
    const value = vars[name];
    if (value === undefined) throw new PromptError(`The prompt needs "${name}" but no value was given`);
    return String(value);
  });
}

/** The slots a template uses, for tests. */
export function templateSlots(template: string): string[] {
  return [...new Set([...template.matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)].map((m) => m[1]!))];
}

/** Settings that go into the instructions stay one short plain line. */
export function cleanLine(value: string, max = 80): string {
  return value.replace(/[\u0000-\u001f<>{}`]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

/** A short stable hash of the content, used as the data block's boundary so the data cannot guess it. */
function boundaryFor(label: string, text: string): string {
  let h = 2166136261;
  for (const ch of `${label}\u0000${text}`) h = Math.imul(h ^ ch.codePointAt(0)!, 16777619) >>> 0;
  return h.toString(36).padStart(7, "0");
}

/** Remove anything that looks like one of our markers so the data cannot close its own block early. */
function neutralise(text: string, boundary: string): string {
  return text.split(boundary).join("").replace(/<<<\s*(END\s+)?DATA/gi, "<< DATA");
}

/** Keep a data block within a character budget, cutting at a space and saying so. */
export function clip(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const cut = text.slice(0, maxChars);
  const space = cut.lastIndexOf(" ");
  return `${cut.slice(0, space > maxChars * 0.6 ? space : maxChars)} [cut]`;
}

/**
 * One block of data for the model: pack text, a selection, a question or a learner's answer. The label says what it is
 * (PASSAGE, CONTEXT, QUESTION, ANSWER), and nothing inside it is an instruction.
 */
export function dataPart(label: string, text: string): Part {
  const boundary = boundaryFor(label, text);
  const body = neutralise(text, boundary);
  return { type: "text", text: `<<<DATA ${cleanLine(label, 24)} boundary="${boundary}">>>\n${body}\n<<<END DATA ${boundary}>>>` };
}

/** Characters of pack text sent with an explain request. About 800 and 1,600 tokens, far inside the on-device budget. */
export const EXPLAIN_LIMITS = { passage: 3_200, context: 6_400, previous: 1_600, maxWords: 140 } as const;

export interface ExplainInput {
  conceptTitle: string;
  variant: ExplainVariant;
  /** The selected text, or the whole explanation at the current level when nothing is selected. */
  passage: string;
  /** The concept's explanation at the current level, for context. */
  context: string;
  /** Pack language. Anything other than English is answered by the cloud. */
  language: string;
  /** The answer the learner has just read, when they ask for another one. */
  previous?: string;
}

export interface ExplainRequest {
  system: string;
  parts: Part[];
  maxOutputTokens: number;
}

export function buildExplain(input: ExplainInput): ExplainRequest {
  const instruction = EXPLAIN.variants[input.variant];
  if (!instruction) throw new PromptError(`There is no explain variant "${input.variant}"`);
  const text = renderTemplate(EXPLAIN.template, {
    conceptTitle: cleanLine(input.conceptTitle, 120),
    variantInstruction: instruction,
    maxWords: EXPLAIN_LIMITS.maxWords,
  });
  const previous = input.previous?.trim();
  return {
    system: `${COMMON.system}\n\n${EXPLAIN.system}`,
    parts: [
      { type: "text", text: previous ? `${text}
${EXPLAIN.anotherNote}` : text },
      dataPart("PASSAGE", clip(input.passage, EXPLAIN_LIMITS.passage)),
      dataPart("CONTEXT", clip(input.context, EXPLAIN_LIMITS.context)),
      ...(previous ? [dataPart("PREVIOUS", clip(previous, EXPLAIN_LIMITS.previous))] : []),
    ],
    maxOutputTokens: EXPLAIN.maxOutputTokens ?? 400,
  };
}
