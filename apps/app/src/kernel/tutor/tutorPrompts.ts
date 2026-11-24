import type { Part } from "@learning-os/kernel";
import { z } from "zod";
import common from "../../../../../prompts/tutor/common.json";
import explain from "../../../../../prompts/tutor/explain.json";
import grade from "../../../../../prompts/tutor/grade.json";
import ask from "../../../../../prompts/tutor/ask.json";
import hint from "../../../../../prompts/tutor/hint.json";
import research from "../../../../../prompts/tutor/research.json";
import coach from "../../../../../prompts/tutor/coach.json";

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
export const ASK = PromptFileSchema.extend({ template: z.string().min(1), threadNote: z.string().min(1) }).parse(ask);
export const RESEARCH = PromptFileSchema.extend({ template: z.string().min(1) }).parse(research);
export const COACH = PromptFileSchema.extend({ template: z.string().min(1) }).parse(coach);
export const HINT = PromptFileSchema.extend({ template: z.string().min(1) }).parse(hint);
export const GRADE = PromptFileSchema.extend({ template: z.string().min(1) }).parse(grade);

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

// ------------------------------------------------------------------ hints and grading

/** Characters of each part sent with a hint or grade request. A written answer is not cut short: if it is too long for the
 * device, the Kernel moves the task to the cloud, which is what the screen then says. */
export const HINT_LIMITS = { stem: 2_400, attempt: 600, earlier: 1_200, key: 1_200, maxWords: 45 } as const;
export const GRADE_LIMITS = { stem: 3_000, rubric: 3_000, reference: 3_000, answer: 40_000 } as const;

export interface HintInput {
  questionType: string;
  stem: string;
  attempt: string;
  earlierHints: string[];
  /** For the model only, so its hint does not mislead. The code checks the result against it before it is shown. */
  answerKey: string;
}

export function buildHint(input: HintInput): ExplainRequest {
  const text = renderTemplate(HINT.template, { questionType: cleanLine(input.questionType, 20), maxWords: HINT_LIMITS.maxWords });
  return {
    system: [COMMON.system, HINT.system].join(String.fromCharCode(10, 10)),
    parts: [
      { type: "text", text },
      dataPart("QUESTION", clip(input.stem, HINT_LIMITS.stem)),
      dataPart("ATTEMPT", clip(input.attempt, HINT_LIMITS.attempt)),
      dataPart("EARLIER HINTS", clip(input.earlierHints.length ? input.earlierHints.map((h, i) => `${i + 1}. ${h}`).join(String.fromCharCode(10)) : "(none)", HINT_LIMITS.earlier)),
      dataPart("ANSWER KEY", clip(input.answerKey, HINT_LIMITS.key)),
    ],
    maxOutputTokens: HINT.maxOutputTokens ?? 120,
  };
}

export interface GradeInput {
  stem: string;
  rubric: readonly { id: string; description: string; marks: number }[];
  reference: string;
  answer: string;
}

export function buildGrade(input: GradeInput): ExplainRequest {
  const rubric = input.rubric.map((c) => `${c.id} | ${c.marks} ${c.marks === 1 ? "mark" : "marks"} | ${c.description}`).join(String.fromCharCode(10));
  return {
    system: [COMMON.system, GRADE.system].join(String.fromCharCode(10, 10)),
    parts: [
      { type: "text", text: GRADE.template },
      dataPart("QUESTION", clip(input.stem, GRADE_LIMITS.stem)),
      dataPart("RUBRIC", clip(rubric, GRADE_LIMITS.rubric)),
      dataPart("REFERENCE", clip(input.reference, GRADE_LIMITS.reference)),
      dataPart("ANSWER", clip(input.answer, GRADE_LIMITS.answer)),
    ],
    maxOutputTokens: GRADE.maxOutputTokens ?? 700,
  };
}

// ------------------------------------------------------------------ questions about a passage

/** Characters of each part sent with a question about a passage. Small enough that a short thread fits the on-device budget. */
export const ASK_LIMITS = { passage: 1_600, context: 3_200, question: 600, thread: 2_400, answer: 700, maxWords: 120 } as const;

/** One earlier question about a passage and its answer. */
export interface AskTurn {
  question: string;
  answer: string;
}

export interface AskInput {
  conceptTitle: string;
  /** The words the learner selected. */
  passage: string;
  /** The concept's explanation at the current level, for context. */
  context: string;
  question: string;
  /** Earlier answered questions about this same passage, oldest first. */
  thread: readonly AskTurn[];
}

/** The thread as one block of text, for a device that takes one message at a time. */
export function threadText(thread: readonly AskTurn[]): string {
  return thread.map((turn, i) => `Q${i + 1}: ${clip(turn.question, ASK_LIMITS.question)}\nA${i + 1}: ${clip(turn.answer, ASK_LIMITS.answer)}`).join("\n\n");
}

/** Whether a thread is short enough to ride along inside one on-device message. */
export function threadFitsDevice(thread: readonly AskTurn[]): boolean {
  return thread.length <= 3 && threadText(thread).length <= ASK_LIMITS.thread;
}

/** The newest turns of a thread that fit one on-device message: a long thread loses its oldest turns, never its newest. */
export function newestThatFit(thread: readonly AskTurn[]): AskTurn[] {
  const kept: AskTurn[] = [];
  for (const turn of [...thread].reverse()) {
    if (kept.length >= 3 || threadText([turn, ...kept]).length > ASK_LIMITS.thread) break;
    kept.unshift(turn);
  }
  return kept;
}

/**
 * One question about a passage as a single message: the passage, the concept's text and the question as data, plus the
 * earlier questions of the thread when there are any. This is what the device answers.
 */
export function buildAsk(input: AskInput): ExplainRequest {
  const text = renderTemplate(ASK.template, { conceptTitle: cleanLine(input.conceptTitle, 120), maxWords: ASK_LIMITS.maxWords });
  return {
    system: `${COMMON.system}

${ASK.system}`,
    parts: [
      { type: "text", text: input.thread.length ? `${text}
${ASK.threadNote}` : text },
      dataPart("PASSAGE", clip(input.passage, ASK_LIMITS.passage)),
      dataPart("CONTEXT", clip(input.context, ASK_LIMITS.context)),
      ...(input.thread.length ? [dataPart("THREAD", threadText(input.thread))] : []),
      dataPart("QUESTION", clip(input.question, ASK_LIMITS.question)),
    ],
    maxOutputTokens: ASK.maxOutputTokens ?? 320,
  };
}

// ------------------------------------------------------------------ research

export const RESEARCH_LIMITS = { question: 600, topic: 120, maxWords: 220 } as const;

export interface ResearchInput {
  question: string;
  /** The pack concept the question comes from, when it comes from one. */
  topic?: string;
}

export function buildResearch(input: ResearchInput): ExplainRequest {
  const topic = input.topic ? cleanLine(input.topic, RESEARCH_LIMITS.topic) : "";
  return {
    system: RESEARCH.system,
    parts: [
      { type: "text", text: renderTemplate(RESEARCH.template, { maxWords: RESEARCH_LIMITS.maxWords }) },
      dataPart("QUESTION", clip(input.question, RESEARCH_LIMITS.question)),
      ...(topic ? [dataPart("TOPIC", topic)] : []),
    ],
    maxOutputTokens: RESEARCH.maxOutputTokens ?? 900,
  };
}

// ------------------------------------------------------------------ study coach (MD-362)

export const COACH_LIMITS = { question: 400, maxWords: 160 } as const;

/** The study coach's instructions and the learner's question as data. The coach reads the pack and progress through tools, not through this prompt. */
export function buildCoach(question: string): ExplainRequest {
  return {
    system: COACH.system,
    parts: [
      { type: "text", text: renderTemplate(COACH.template, { maxWords: COACH_LIMITS.maxWords }) },
      dataPart("QUESTION", clip(question, COACH_LIMITS.question)),
    ],
    maxOutputTokens: COACH.maxOutputTokens ?? 700,
  };
}
