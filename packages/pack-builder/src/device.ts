import { runStructured, StructuredOutputError, type DoneResult, type Kernel, type Task } from "@learning-os/kernel";
import { PACK_SCHEMA_VERSION, PackSchema, QuestionSchema, type Pack } from "@learning-os/schema";
import { z } from "zod";
import { assignStableIds, normalizeText, shortHash, slug } from "./ids";
import { wrapBareLatex } from "./latex";
import { cleanSetting, delimitSource, PromptError, PromptSchema, renderTemplate, RulesSchema, type Prompt, type Rules } from "./prompts";
import type { PreviousBuild } from "./types";

/**
 * The device tier (ADR-003): short notes become a pack with the on-device model alone. Each step is one small
 * single-turn structured-output task through the Kernel, with the Kernel's one repair attempt, kept on the device
 * (`privacy: "device-only"`), so nothing here can reach the cloud. What this tier does not do: diagrams, code-checked
 * answers, worked examples, or a deep explanation (the pack's `deep` field then repeats the standard one, and the
 * pack says `builtOn: "device"`).
 */

// --- Which tier -------------------------------------------------------------------------------

/** Characters of notes in one piece. About 1,500 tokens: far inside the on-device input budget with the prompt around it. */
export const DEVICE_PIECE_CHARS = 6_000;
/** More pieces than this is too much to build on a device in one sitting (about 4,000 words). */
export const MAX_DEVICE_PIECES = 4;
export const MAX_DEVICE_CONCEPTS = 8;

export type PackTier = "device" | "cloud";

export interface TierInput {
  /** Length of the notes, in characters. */
  chars: number;
  /** How many pieces the notes really split into (`splitIntoPieces` with no cap). Preferred over `chars`, which cannot see paragraph waste. */
  pieces?: number;
  hasPdf: boolean;
  /** Anything other than English: the on-device model writes English. */
  nonEnglish?: boolean;
  deviceReady: boolean;
  online: boolean;
  /** The person's own choice. Honoured only when it is possible. */
  override?: PackTier;
}

export interface TierDecision {
  tier: PackTier;
  reason: "fits-on-device" | "too-large" | "pdf" | "non-english" | "no-local-model" | "chosen" | "offline-on-device";
  /** What the person is told about the limits of this choice. */
  limits: string[];
  /** Whether the other tier is open to them as an override. */
  canOverride: boolean;
  /** The cloud build cannot start now (offline). */
  waitsForConnection: boolean;
}

export const DEVICE_LIMITS = [
  "Built on this device, the pack has no diagrams, no worked examples and no checked numeric answers, and each concept has a simple and a standard explanation only.",
];

/**
 * Decide where a pack is built. Pure. Short notes with a ready local model build on the device; anything larger, a PDF, a
 * language the device does not write, or no local model builds in the cloud. Offline with a local model builds on the
 * device whatever the size (only the first pieces are used, and the limits say so).
 */
export function routePackBuild(input: TierInput): TierDecision {
  const pieces = input.pieces ?? Math.ceil(input.chars / DEVICE_PIECE_CHARS);
  const fits = pieces <= MAX_DEVICE_PIECES;
  const deviceCan = input.deviceReady && !input.hasPdf && !input.nonEnglish;
  const cloudCan = input.online;

  const device = (reason: TierDecision["reason"], limits: string[] = []): TierDecision => ({
    tier: "device",
    reason,
    limits: [...DEVICE_LIMITS, ...limits],
    canOverride: cloudCan,
    waitsForConnection: false,
  });
  const cloud = (reason: TierDecision["reason"]): TierDecision => ({
    tier: "cloud",
    reason,
    limits: [],
    canOverride: deviceCan,
    waitsForConnection: !cloudCan,
  });
  const truncation = fits ? [] : [`Offline, only the first ${MAX_DEVICE_PIECES * DEVICE_PIECE_CHARS} characters of your notes are used.`];

  if (input.override === "device" && deviceCan) return device("chosen", fits ? [] : [`Only the first ${MAX_DEVICE_PIECES * DEVICE_PIECE_CHARS} characters of your notes are used.`]);
  if (input.override === "cloud" && cloudCan) return cloud("chosen");

  if (input.hasPdf) return cloud("pdf");
  if (input.nonEnglish) return cloud("non-english");
  if (!input.deviceReady) return cloud("no-local-model");
  if (!input.online) return device("offline-on-device", truncation);
  return fits ? device("fits-on-device") : cloud("too-large");
}

/** A rough check that notes are mostly not in a Latin script (the on-device model writes English): more than a fifth of the letters. */
export function looksNonEnglish(text: string): boolean {
  const letters = text.match(/\p{L}/gu) ?? [];
  if (letters.length < 20) return false;
  const other = letters.filter((ch) => !/[\u0000-ɏ]/.test(ch)).length;
  return other / letters.length > 0.2;
}

// --- Pieces -----------------------------------------------------------------------------------

/**
 * Split notes into pieces of at most `maxChars`, at paragraph (then sentence, then word) boundaries, and keep at most
 * `maxPieces`. Nothing is rewritten: joining the pieces gives the start of the notes back, whitespace aside.
 */
export function splitIntoPieces(text: string, maxChars = DEVICE_PIECE_CHARS, maxPieces = MAX_DEVICE_PIECES): string[] {
  const pieces: string[] = [];
  let current = "";
  const push = () => {
    if (current.trim()) pieces.push(current.trim());
    current = "";
  };
  const addUnit = (unit: string) => {
    if (current && current.length + unit.length + 2 > maxChars) push();
    current = current ? `${current}\n\n${unit}` : unit;
  };
  for (const paragraph of text.replace(/\r\n/g, "\n").split(/\n{2,}/)) {
    const unit = paragraph.trim();
    if (!unit) continue;
    if (unit.length <= maxChars) {
      addUnit(unit);
      continue;
    }
    // A paragraph longer than a piece: split by sentence, then hard-cut at a space.
    for (const sentence of unit.split(/(?<=[.!?])\s+/)) {
      let rest = sentence;
      while (rest.length > maxChars) {
        const cut = rest.lastIndexOf(" ", maxChars);
        const at = cut > maxChars * 0.5 ? cut : maxChars;
        addUnit(rest.slice(0, at));
        rest = rest.slice(at).trim();
      }
      if (rest) addUnit(rest);
    }
  }
  push();
  return pieces.slice(0, maxPieces);
}

// --- Prompts ----------------------------------------------------------------------------------

export const DEVICE_PROMPT_KEYS = ["common", "outline", "explain", "questions", "hints"] as const;
export type DevicePromptKey = (typeof DEVICE_PROMPT_KEYS)[number];
export type DevicePromptSet = Record<Exclude<DevicePromptKey, "common">, Prompt> & { common: Rules };

export function parseDevicePrompts(raw: Partial<Record<DevicePromptKey, unknown>>): DevicePromptSet {
  const entries = DEVICE_PROMPT_KEYS.map((key) => {
    if (raw[key] === undefined) throw new PromptError(`Missing device prompt "${key}"`);
    return [key, (key === "common" ? RulesSchema : PromptSchema).parse(raw[key])] as const;
  });
  return Object.fromEntries(entries) as DevicePromptSet;
}

// --- What the model returns -------------------------------------------------------------------

// A small model that loses its way can write a run of control characters ("\u0005\u0005..."). That is not text: it is refused,
// so the Kernel's one repair attempt asks again instead of the pack keeping garbage.
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/;
const text = z.string().trim().min(1).refine((t) => !CONTROL.test(t), "contains control characters");

export const DeviceOutlineSchema = z.object({ concepts: z.array(z.object({ title: text.max(120), summary: text.max(500) })).min(1).max(8) });
export const DeviceExplainSchema = z.object({ simple: text, standard: text });
export const DeviceQuestionsSchema = z.object({
  questions: z
    .array(
      z.object({
        type: z.enum(["mcq", "short"]),
        stem: text,
        options: z.array(text).max(6).optional(),
        answer: text,
        rubric: z.object({ criteria: z.array(z.object({ description: text, marks: z.number().positive().max(10) })).min(1).max(6) }).optional(),
      }),
    )
    .min(1)
    .max(5),
});
export const DeviceHintsSchema = z.object({ ladders: z.array(z.object({ question: z.number().int().positive(), hints: z.array(text).min(1).max(3) })).max(5) });

/** The JSON Schema the device is asked to follow, so its output is constrained as it writes. */
export function deviceJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const out = z.toJSONSchema(schema) as Record<string, unknown>;
  delete out.$schema;
  return out;
}

// --- Building ---------------------------------------------------------------------------------

export interface DeviceBuildInput {
  title: string;
  /** The notes, as written. */
  text: string;
  /** Subject profile id recorded on the pack. */
  subjectProfile: string;
  /** What the learner is studying, in their words. */
  subject?: string;
  level: string;
  /** Questions per concept (2 or 3). */
  questionsPerConcept?: number;
  /** An earlier build of the same notes. Matching concept titles and question stems keep their ids. */
  previous?: PreviousBuild;
}

/** The id a device pack gets from its title and notes, so a rebuild of the same notes finds the pack already on this device. */
export function devicePackId(title: string, text: string): string {
  return `${slug(cleanSetting(title, 120) || "My notes", "pack", 40)}-${shortHash(text)}`;
}

export type DeviceBuildStep = "outline" | "explain" | "questions" | "hints" | "assemble";

export interface DeviceProgress {
  step: DeviceBuildStep;
  /** Steps finished and the total planned so far (the total grows when the outline is known). */
  done: number;
  total: number;
  /** "Reading part 2 of 3", "Writing: Osmosis". */
  label: string;
}

export interface DeviceFlag {
  code: "concept-skipped" | "questions-skipped" | "question-dropped" | "hints-skipped" | "notes-cut";
  message: string;
}

export interface DeviceBuildResult {
  pack: Pack;
  flags: DeviceFlag[];
  /** Every model run, for the run badge and the usage count. All of them ran on the device. */
  runs: DoneResult[];
}

export class DeviceBuildError extends Error {
  constructor(
    public code: "NO_NOTES" | "NO_CONCEPTS" | "INVALID_PACK",
    message: string,
  ) {
    super(message);
    this.name = "DeviceBuildError";
  }
}

export interface DeviceBuildDeps {
  kernel: Kernel;
  prompts: DevicePromptSet;
  onProgress?: (progress: DeviceProgress) => void;
  signal?: AbortSignal;
}

const system = (prompts: DevicePromptSet, key: Exclude<DevicePromptKey, "common">) => `${prompts.common.system}\n\n${prompts[key].system}`;

/** Match "B", "(b)" or the option's own words to the option it points at. */
function matchOption(answer: string, options: string[]): string | undefined {
  return options.find((o) => o === answer) ?? options.find((o) => normalizeText(o) === normalizeText(answer));
}

/** True when a hint gives the answer away: it contains the whole answer (for answers long enough to be unmistakable). */
function leaksAnswer(hint: string, answer: string): boolean {
  const a = normalizeText(answer);
  return a.length >= 4 && normalizeText(hint).includes(a);
}

/**
 * Build a pack from notes with the on-device model alone: split into pieces, outline each piece, then for each concept
 * write the explanations, the questions and a hint ladder. A concept or step that fails after the Kernel's one repair
 * attempt is skipped and flagged; a failure that is not about the model's output (the model is not ready, the person
 * stopped it) is thrown.
 */
export async function buildDevicePack(input: DeviceBuildInput, deps: DeviceBuildDeps): Promise<DeviceBuildResult> {
  const { kernel, prompts, signal } = deps;
  const flags: DeviceFlag[] = [];
  const runs: DoneResult[] = [];
  const level = cleanSetting(input.level) || "General";
  const title = cleanSetting(input.title, 120) || "My notes";
  const perConcept = Math.min(3, Math.max(2, input.questionsPerConcept ?? 3));
  const hintCount = 3;

  const pieces = splitIntoPieces(input.text);
  if (pieces.length === 0) throw new DeviceBuildError("NO_NOTES", "There is nothing to read in these notes.");
  if (input.text.trim().length > pieces.join("\n\n").length + pieces.length * 2) {
    flags.push({ code: "notes-cut", message: `Only the first ${pieces.length} parts of the notes were used.` });
  }
  const fingerprint = shortHash(input.text);

  let done = 0;
  let total = pieces.length + 1;
  const tick = (step: DeviceBuildStep, label: string) => {
    done += 1;
    deps.onProgress?.({ step, done, total, label });
  };
  const announce = (step: DeviceBuildStep, label: string) => deps.onProgress?.({ step, done, total, label });
  const stop = () => {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
  };

  /** One small task, kept on the device, with the one repair attempt. Null when the output stays unusable. */
  async function step<T>(
    key: Exclude<DevicePromptKey, "common">,
    vars: Record<string, string | number>,
    data: Task["parts"],
    schema: z.ZodType<T>,
  ): Promise<T | null> {
    stop();
    const prompt = prompts[key];
    const task: Task = {
      kind: "pack.quick",
      parts: [{ type: "text", text: renderTemplate(prompt.template, vars) }, ...data],
      system: system(prompts, key),
      schema: deviceJsonSchema(schema),
      privacy: "device-only",
      maxOutputTokens: prompt.maxOutputTokens,
      signal,
    };
    try {
      const result = await runStructured(kernel, task, schema);
      if (result.status === "queued") return null;
      runs.push(...result.runs);
      return result.value;
    } catch (error) {
      if (error instanceof StructuredOutputError) {
        runs.push(...error.runs);
        return null;
      }
      throw error;
    }
  }

  const sourceData = (pieceIndex: number, body: string) =>
    delimitSource({ sourceId: "notes", unitId: `piece-${pieceIndex + 1}`, label: `part ${pieceIndex + 1}`, body, fingerprint });

  // 1. Outline each piece.
  interface Found {
    title: string;
    summary: string;
    piece: number;
  }
  const found: Found[] = [];
  const seen = new Set<string>();
  for (const [index, piece] of pieces.entries()) {
    announce("outline", `Reading part ${index + 1} of ${pieces.length}`);
    const outline = await step("outline", { title, level, maxConcepts: Math.max(2, Math.ceil(MAX_DEVICE_CONCEPTS / pieces.length) + 1) }, sourceData(index, piece), DeviceOutlineSchema);
    tick("outline", `Read part ${index + 1} of ${pieces.length}`);
    for (const concept of outline?.concepts ?? []) {
      const key = normalizeText(concept.title);
      if (!key || seen.has(key) || found.length >= MAX_DEVICE_CONCEPTS) continue;
      seen.add(key);
      found.push({ ...concept, piece: index });
    }
  }
  if (found.length === 0) throw new DeviceBuildError("NO_CONCEPTS", "No ideas could be found in these notes on this device. Try a longer or clearer piece of text.");
  total = pieces.length + found.length * 3 + 1;

  // 2. Each concept: explanations, questions, hints.
  const takenConcepts = new Set<string>();
  const takenQuestions = new Set<string>();
  const concepts: Pack["concepts"] = [];
  const questions: Pack["questions"] = [];
  for (const concept of found) {
    const conceptVars = { title, level, conceptTitle: cleanSetting(concept.title, 120), conceptSummary: cleanSetting(concept.summary, 500) };
    const context = sourceData(concept.piece, pieces[concept.piece]!);

    announce("explain", `Writing: ${concept.title}`);
    const explain = await step("explain", conceptVars, context, DeviceExplainSchema);
    tick("explain", `Wrote: ${concept.title}`);
    if (!explain) {
      flags.push({ code: "concept-skipped", message: `"${concept.title}" was left out because this device could not write it.` });
      done += 2; // its questions and hints are not attempted
      deps.onProgress?.({ step: "hints", done, total, label: `Skipped: ${concept.title}` });
      continue;
    }
    const id = assignStableIds(
      [concept],
      (item) => item.title,
      (input.previous?.concepts ?? []).filter((item) => !takenConcepts.has(item.id)).map((item) => ({ id: item.id, text: item.title })),
      (item) => slug(item.title, "concept", 40),
      takenConcepts,
    )[0]!;
    concepts.push({
      id,
      title: concept.title,
      summary: concept.summary,
      prerequisites: [],
      // The pack format has three levels; this tier writes two, so the deep one repeats the standard one rather than inventing more.
      explanations: { simple: wrapBareLatex(explain.simple), standard: wrapBareLatex(explain.standard), deep: wrapBareLatex(explain.standard) },
      sourceRefs: [],
    });

    announce("questions", `Questions: ${concept.title}`);
    const drafted = await step("questions", { ...conceptVars, questionCount: perConcept }, context, DeviceQuestionsSchema);
    tick("questions", `Questions: ${concept.title}`);
    if (!drafted) {
      flags.push({ code: "questions-skipped", message: `No questions were written for "${concept.title}".` });
      done += 1;
      deps.onProgress?.({ step: "hints", done, total, label: `Skipped hints: ${concept.title}` });
      continue;
    }

    // Keep only the questions that are valid on their own, before spending a step on their hints.
    const valid: { raw: (typeof drafted.questions)[number]; answer: string }[] = [];
    for (const original of drafted.questions) {
      // Formulas written with no dollar signs are wrapped so they render (the same wrap on the answer and its options keeps them equal).
      const raw = { ...original, stem: wrapBareLatex(original.stem), answer: wrapBareLatex(original.answer), ...(original.options ? { options: original.options.map(wrapBareLatex) } : {}) };
      if (raw.type === "mcq") {
        const options = [...new Set(raw.options ?? [])];
        const answer = matchOption(raw.answer, options);
        if (options.length < 2 || !answer) {
          flags.push({ code: "question-dropped", message: `A multiple-choice question in "${concept.title}" was left out: its answer was not one of its options.` });
          continue;
        }
        valid.push({ raw: { ...raw, options }, answer });
      } else if (!raw.rubric) {
        flags.push({ code: "question-dropped", message: `A written question in "${concept.title}" was left out: it had no marking guide.` });
      } else {
        valid.push({ raw, answer: raw.answer });
      }
    }
    if (valid.length === 0) {
      done += 1;
      deps.onProgress?.({ step: "hints", done, total, label: `Skipped hints: ${concept.title}` });
      continue;
    }

    announce("hints", `Hints: ${concept.title}`);
    const numbered = valid.map((q, i) => `Question ${i + 1}: ${q.raw.stem}\nAnswer: ${q.answer}`).join("\n\n");
    const hinted = await step("hints", { title, conceptTitle: conceptVars.conceptTitle, hintCount }, [
      ...delimitSource({ sourceId: "questions", unitId: `${id}-questions`, label: "questions", body: numbered, fingerprint: shortHash(numbered) }),
    ], DeviceHintsSchema);
    tick("hints", `Hints: ${concept.title}`);
    if (!hinted) flags.push({ code: "hints-skipped", message: `The questions for "${concept.title}" have no hints.` });

    const questionIds = assignStableIds(
      valid,
      (item) => item.raw.stem,
      (input.previous?.questions ?? []).filter((item) => item.conceptIds.includes(id)).map((item) => ({ id: item.id, text: item.stem })),
      (item) => `${id.slice(0, 40)}-q-${shortHash(normalizeText(item.raw.stem))}`,
      takenQuestions,
    );
    valid.forEach(({ raw, answer }, index) => {
      const ladder = (hinted?.ladders.find((l) => l.question === index + 1)?.hints ?? []).map(wrapBareLatex).filter((h) => !leaksAnswer(h, answer)).slice(0, 3);
      const candidate = {
        id: questionIds[index]!,
        conceptIds: [id],
        type: raw.type,
        stem: raw.stem,
        ...(raw.type === "mcq" ? { options: raw.options } : {}),
        answer,
        hintLadder: ladder,
        ...(raw.type === "short" && raw.rubric
          ? { rubric: { criteria: raw.rubric.criteria.map((c, i) => ({ id: `c${i + 1}`, description: c.description, marks: c.marks })) } }
          : {}),
      };
      const parsed = QuestionSchema.safeParse(candidate);
      if (parsed.success) questions.push(parsed.data);
      else flags.push({ code: "question-dropped", message: `A question in "${concept.title}" was left out because it was not valid.` });
    });
  }

  if (concepts.length === 0) throw new DeviceBuildError("NO_CONCEPTS", "This device could not write any concept from these notes. Try shorter notes, or build in the cloud.");

  announce("assemble", "Putting the pack together");
  const parsed = PackSchema.safeParse({
    schemaVersion: PACK_SCHEMA_VERSION,
    id: input.previous?.packId ?? devicePackId(title, input.text),
    title,
    subjectProfile: input.subjectProfile,
    ...(cleanSetting(input.subject ?? "", 80) ? { subject: cleanSetting(input.subject ?? "", 80) } : {}),
    level,
    language: "en",
    concepts,
    questions,
    workedExamples: [],
    diagrams: [],
    builtOn: "device",
  });
  if (!parsed.success) {
    throw new DeviceBuildError("INVALID_PACK", `The pack did not pass validation: ${parsed.error.issues[0]?.message ?? "unknown problem"}`);
  }
  tick("assemble", "Pack ready");
  return { pack: parsed.data, flags, runs };
}
