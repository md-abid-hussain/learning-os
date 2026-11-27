import { KernelError, runStructured, type DoneResult, type Kernel, type RejectCode, type Task, type Trace } from "@learning-os/kernel";
import { VerifyReplySchema, lastCodeNumber, numbersMatch, parseNumber, reconcileWithSandbox } from "@learning-os/pack-builder";
import { isEnglish } from "@/kernel/tutor/tutorTasks";
import { detectConfidently, languageName } from "@/lib/language";
import { fallbackHint, stateFinalAnswer } from "./leak";
import { MAX_HINTS, buildRead, buildSnapHint, buildSolve, buildVerify, type BuiltPrompt } from "./prompts";

/**
 * Snap & Solve, step by step. Every model call is a Kernel task: reading the photo and writing hints are kind `hint`
 * (on the device when its model is ready), the worked solution is kind `solve` with code execution (cloud only, only when
 * the learner asks), and its check is the Pack Builder's `pack.verify` (the cloud solves the question again by running
 * code, without seeing the worked answer). Each result carries the Kernel's trace, so the screen can say where it ran.
 */

export interface Photo {
  mimeType: "image/png" | "image/jpeg";
  base64: string;
}

const task = (kind: Task["kind"], built: BuiltPrompt, extra: Partial<Task> = {}): Task => ({
  kind,
  system: built.system,
  parts: built.parts,
  maxOutputTokens: built.maxOutputTokens,
  ...(built.cloudMaxOutputTokens ? { cloudMaxOutputTokens: built.cloudMaxOutputTokens } : {}),
  ...(built.thinking ? { thinking: built.thinking } : {}),
  ...extra,
});

/**
 * A question in another language is answered in it, and that needs the cloud (on-device answers are in English). English and
 * text with no clear language are left exactly as they were.
 */
export function inQuestionsLanguage(base: Task, question: string): Task {
  const language = detectConfidently(question);
  if (!language || isEnglish(language)) return base;
  return { ...base, needs: [...new Set([...(base.needs ?? []), "non-english" as const])], parts: [...base.parts, { type: "text", text: `Write the answer in ${languageName(language)}, the language of the question.` }] };
}

/** A step the Kernel refused (a device-only workspace, the cloud allowance, offline with nothing to wait in). */
export type Blocked = { status: "blocked"; code: RejectCode };

// ------------------------------------------------------------------ reading

export type ReadOutcome =
  | { status: "read"; question: string; trace: Trace }
  /** The model found no question: `seen` says what the photo shows instead (or what it could not read). */
  | { status: "no-question"; seen: string; trace: Trace }
  /** The model answered with nothing, twice. Not the photo's fault. */
  | { status: "empty"; trace: Trace }
  | { status: "queued"; jobId: string }
  /** Offline, and the on-device model did not take the photo. The photo stays; the learner may type the question. */
  | { status: "needs-connection" }
  | Blocked
  | { status: "failed" };

/** The plain reading task: kind `hint`, so it routes like one (device when ready, offline included). */
export const readTask = (photo: Photo, signal?: AbortSignal): Task => task("hint", buildRead(photo), { signal });

/**
 * The reading task as it should run now: on the cloud vision model, which reads handwriting, screenshots and diagrams far
 * better than the device, unless the cloud cannot be used (device-only, offline, the allowance used up). Then the plain task
 * routes as before.
 */
export function readTaskFor(kernel: Pick<Kernel, "plan">, photo: Photo, signal?: AbortSignal): Task {
  const cloud: Task = { ...readTask(photo, signal), needs: ["learner-chose-cloud"], urgency: "interactive", queueIfOffline: false };
  const planned = kernel.plan(cloud);
  return planned.action === "run" && planned.target === "cloud" ? cloud : readTask(photo, signal);
}

export type ParsedRead = { kind: "question"; text: string } | { kind: "no-question"; seen: string } | { kind: "empty" };

/** What the reading model said: a question, "no question" (with what it saw), or nothing at all. */
export function parseRead(text: string): ParsedRead {
  const cleaned = text.trim().replace(/^```\w*\s*|\s*```$/g, "").replace(/^["“]|["”]$/g, "").trim();
  if (!cleaned) return { kind: "empty" };
  const none = /^(?:\*\*)?(?:no[_ ]question|unreadable)\s*[:.\-–—]?\s*(?:\*\*)?\s*/i.exec(cleaned);
  if (none) return { kind: "no-question", seen: cleaned.slice(none[0].length).trim() };
  if (cleaned.length < 3) return { kind: "empty" };
  return { kind: "question", text: cleaned };
}

export function readResult(result: DoneResult): ReadOutcome {
  const parsed = parseRead(result.text);
  if (parsed.kind === "question") return { status: "read", question: parsed.text, trace: result.trace };
  if (parsed.kind === "no-question") return { status: "no-question", seen: parsed.seen, trace: result.trace };
  return { status: "empty", trace: result.trace };
}

/** Refusals that only mean "not the cloud right now": the plain task may still read the photo (device, or the offline queue). */
const CLOUD_GONE = new Set(["OFFLINE", "NEEDS_CLOUD_BUT_DEVICE_ONLY", "CLOUD_LIMIT_REACHED"]);

export async function readPhoto(kernel: Kernel, photo: Photo, signal?: AbortSignal): Promise<ReadOutcome> {
  const cloudFirst = readTaskFor(kernel, photo, signal);
  try {
    return await attemptRead(kernel, cloudFirst, signal);
  } catch (error) {
    // The connection or the policy changed between choosing the cloud and running: route the plain task as usual (MD-475).
    if (error instanceof KernelError && cloudFirst.needs?.length && CLOUD_GONE.has(error.code)) {
      try {
        return await attemptRead(kernel, readTask(photo, signal), signal);
      } catch (again) {
        return readFailure(kernel, readTask(photo, signal), again, signal);
      }
    }
    return readFailure(kernel, cloudFirst, error, signal);
  }
}

async function attemptRead(kernel: Kernel, request: Task, signal?: AbortSignal): Promise<ReadOutcome> {
  let result = await kernel.run(request);
  if (result.status === "queued") return { status: "queued", jobId: result.jobId };
  let outcome = readResult(result);
  // An empty reply is the model's, not the photo's: ask once more before saying anything.
  if (outcome.status === "empty" && !signal?.aborted) {
    result = await kernel.run({ ...request, queueIfOffline: false });
    if (result.status === "queued") return { status: "queued", jobId: result.jobId };
    outcome = readResult(result);
  }
  return outcome;
}

function readFailure(kernel: Kernel, request: Task, error: unknown, signal?: AbortSignal): ReadOutcome {
  if (error instanceof KernelError) return { status: "blocked", code: error.code };
  if (signal?.aborted) throw error;
  // Offline the Kernel only asks the SDK for the device model. If the SDK says it cannot take an image, that is the
  // answer: the photo needs a connection. (Nothing here asks the browser's model directly.)
  const planned = kernel.plan(request);
  if (planned.action === "run" && planned.target === "device" && planned.mode === "ONLY_ON_DEVICE") return { status: "needs-connection" };
  return { status: "failed" };
}

// ------------------------------------------------------------------ hints

export interface HintContext {
  question: string;
  /** The hints already shown, in order. */
  earlier: readonly string[];
  /** The worked answer, once the learner has asked for it: a hint is then also checked against it. */
  knownAnswer?: string;
  signal?: AbortSignal;
}

export type HintOutcome =
  | {
      status: "hint";
      text: string;
      /** The Kernel's trace for the hint, or null when the hint is the fixed fallback (no model wrote it). */
      trace: Trace | null;
      /** How many of the model's hints the answer check refused before this one. */
      refused: number;
    }
  | { status: "queued"; jobId: string }
  | Blocked
  | { status: "failed" };

export const hintTask = (context: HintContext, extra?: string): Task =>
  inQuestionsLanguage(task("hint", buildSnapHint({ question: context.question, earlier: context.earlier, rung: context.earlier.length + 1, extra }), { signal: context.signal }), context.question);

/** The hint's text without quotes or a "Hint 2:" label the model put in front (the screen already numbers each hint). */
export const clean = (text: string) =>
  text
    .trim()
    .replace(/^["“]|["”]$/g, "")
    .replace(/^\s*[*_#>\s]*hint\s*(?:#|no\.?|number)?\s*\d+(?:\s*(?:of|\/)\s*\d+)?\s*(?:[*_]{1,2})?\s*[:.,;\-–—)]\s*(?:[*_]{1,2})?\s*/i, "")
    .trim();

/**
 * The hint to show from what the model wrote. A hint that states the final answer is refused: the model writes once more
 * with a firm note, and if that one is refused too, a fixed nudge is shown (it carries no answer and no badge).
 */
export async function checkedHint(kernel: Kernel, context: HintContext, first: DoneResult): Promise<HintOutcome> {
  if (context.earlier.length >= MAX_HINTS) return { status: "failed" };
  const rung = context.earlier.length + 1;
  const accept = (result: DoneResult, refused: number): HintOutcome | null => {
    const text = clean(result.text);
    return text && !stateFinalAnswer(text, context.knownAnswer) ? { status: "hint", text, trace: result.trace, refused } : null;
  };
  const one = accept(first, 0);
  if (one) return one;
  try {
    const note = "Your last hint gave the answer away. Write a different hint that points at the next idea instead, and does not state any final value.";
    const again = await kernel.run({ ...hintTask(context, note), queueIfOffline: false });
    if (again.status === "done") {
      const two = accept(again, 1);
      if (two) return two;
    }
  } catch (error) {
    if (context.signal?.aborted) throw error;
    // Falls through to the fixed hint: the learner still gets a safe nudge.
  }
  return { status: "hint", text: fallbackHint(rung), trace: null, refused: 2 };
}

export async function writeHint(kernel: Kernel, context: HintContext): Promise<HintOutcome> {
  if (context.earlier.length >= MAX_HINTS) return { status: "failed" };
  try {
    const first = await kernel.run(hintTask(context));
    if (first.status === "queued") return { status: "queued", jobId: first.jobId };
    return await checkedHint(kernel, context, first);
  } catch (error) {
    if (error instanceof KernelError) return { status: "blocked", code: error.code };
    if (context.signal?.aborted) throw error;
    return { status: "failed" };
  }
}

// ------------------------------------------------------------------ the worked solution and its check

/** `confirmed`: the calculation agrees. `mismatch`: it does not. `unchecked`: nothing to compare (no number, no code run). */
export type SolutionCheck =
  | { status: "confirmed"; computed: string; trace: Trace }
  | { status: "mismatch"; computed: string; trace: Trace }
  | { status: "unchecked"; reason: "no-number" | "no-code-run" | "unanswerable" | "check-failed"; trace?: Trace };

export interface Solution {
  /** The numbered steps and the final "Answer:" line, as Markdown. */
  text: string;
  /** What the solution says its answer is, when it has an "Answer:" line. */
  answer: string | null;
  trace: Trace;
  check: SolutionCheck;
}

export type SolveOutcome = { status: "solution"; solution: Solution } | { status: "queued"; jobId: string } | Blocked | { status: "failed" };

/** Relative tolerance when the worked answer is compared with the calculation: rounding in the last digit is not a disagreement. */
export const CHECK_TOLERANCE = 1e-6;

export const solveTask = (question: string, signal?: AbortSignal): Task =>
  inQuestionsLanguage(task("solve", buildSolve(question), { codeExecution: true, urgency: "interactive", signal }), question);

/** The text of the last "Answer:" line. */
export function answerOf(text: string): string | null {
  const lines = [...text.matchAll(/^\s*(?:\*\*)?answer(?:\*\*)?\s*:\s*(.+)$/gim)];
  const last = lines.at(-1)?.[1]?.trim();
  return last ? last.replace(/\*\*/g, "").replace(/\$/g, "").trim() : null;
}

/** "x = 7" is the number 7 said with its variable: the leading "name =" is dropped. A second "=" is left in, so "x = 7 or x = -3" is still not one number. */
export function withoutAssignment(answer: string): string {
  return answer.replace(/^\s*[A-Za-z][A-Za-z0-9_']*(?:_\{?[A-Za-z0-9]+\}?)?\s*=\s*(?=[-−‒–]?\s*[\d.])/, "");
}

/** One number, optionally with a short unit ("7", "-2.5", "7 m/s", "3 x 10^8 m"): not "x = 7 or x = -3", not "2x + 3". */
export function isSingleNumber(answer: string): boolean {
  const text = answer.replace(/[−‒–]/g, "-").trim();
  const match = /^-?[\d.,]+(?:\s*\/\s*\d+)?(?:\s*[×x*·]\s*10\s*(?:\^|\*\*)\s*\{?-?\d+\}?)?\s*(.*)$/i.exec(text);
  if (!match) return false;
  const unit = match[1]!.trim();
  return unit.length <= 14 && !/\d/.test(unit.replace(/[²³]/g, "")) && !/[=,;]|\b(?:or|and)\b/i.test(unit) && unit.split(/\s+/).length <= 2;
}

/** Units the check knows, by the spellings a model uses. Anything else is "unknown" and never makes a disagreement. */
const KNOWN_UNITS: Record<string, string[]> = {
  m: ["m", "meter", "metre"], cm: ["cm", "centimeter", "centimetre"], mm: ["mm", "millimeter", "millimetre"], km: ["km", "kilometer", "kilometre"],
  s: ["s", "sec", "second"], ms: ["ms", "millisecond"], min: ["min", "minute"], h: ["h", "hr", "hour"],
  kg: ["kg", "kilogram"], g: ["g", "gram"], mg: ["mg", "milligram"], l: ["l", "liter", "litre"], ml: ["ml", "milliliter", "millilitre"],
  n: ["n", "newton"], j: ["j", "joule"], kj: ["kj", "kilojoule"], w: ["w", "watt"], pa: ["pa", "pascal"], hz: ["hz", "hertz"],
  mol: ["mol", "mole"], k: ["k", "kelvin"], deg: ["deg", "°", "degree"], "%": ["%", "percent"], v: ["v", "volt"], a: ["a", "amp", "ampere"],
};
const CANONICAL = new Map(Object.entries(KNOWN_UNITS).flatMap(([canon, spellings]) => spellings.map((x) => [x, canon] as const)));

/** One unit word as its canonical unit, or null when it is not one this check knows. */
const known = (word: string): string | null => CANONICAL.get(word) ?? CANONICAL.get(word.replace(/s$/, "")) ?? null;

/**
 * A unit as a comparable token ("m/s", "meters per second", "Meters / second" are the same), or null when any part of it is a
 * unit this check does not know (compound or unusual units, exponents): those are never compared.
 */
export function normalizeUnit(unit: string): string | null {
  const flat = unit.toLowerCase().replace(/\s+per\s+/g, "/").replace(/\s*\/\s*/g, "/").replace(/[\s.]/g, "");
  const parts = flat.split("/").map(known);
  return parts.length > 0 && parts.every((p) => p !== null) ? parts.join("/") : null;
}

/** The unit written after a single number: "7 m/s" gives "m/s"; "7" gives null. */
export function unitOfAnswer(answer: string): string | null {
  const text = answer.replace(/[−‒–]/g, "-").trim();
  const match = /^-?[\d.,]+(?:\s*\/\s*\d+)?(?:\s*[×x*·]\s*10\s*(?:\^|\*\*)\s*\{?-?\d+\}?)?\s*(.*)$/i.exec(text);
  const unit = match?.[1]?.trim();
  return unit ? unit : null;
}

/** Two units disagree only when both are given, both are known units, and they are different. Anything else is not a disagreement. */
export const unitsDisagree = (a: string | null | undefined, b: string | null | undefined): boolean => {
  if (!a || !b) return false;
  const [x, y] = [normalizeUnit(a), normalizeUnit(b)];
  return x !== null && y !== null && x !== y;
};

/** Compare the worked answer with an independent run of the calculation. Never throws on a failed check. */
export async function checkAnswer(kernel: Kernel, question: string, answer: string | null, signal?: AbortSignal): Promise<SolutionCheck> {
  if (answer && /unanswerable/i.test(answer)) return { status: "unchecked", reason: "unanswerable" };
  const bare = answer === null ? null : withoutAssignment(answer);
  const stated = bare === null || !isSingleNumber(bare) ? undefined : parseNumber(bare);
  if (stated === undefined) return { status: "unchecked", reason: "no-number" };
  try {
    const verify = task("pack.verify", buildVerify(question), { needs: ["tools.code"], codeExecution: true, queueIfOffline: false, urgency: "interactive", signal });
    const result = await runStructured(kernel, verify, VerifyReplySchema);
    if (result.status === "queued") return { status: "unchecked", reason: "check-failed" };
    const last = result.runs[result.runs.length - 1]!;
    const ran = result.runs.reduce((n, run) => n + (run.codeExecutions?.length ?? 0), 0);
    const computedText = String(result.value.value);
    if (/unanswerable/i.test(computedText)) return { status: "unchecked", reason: "unanswerable", trace: last.trace };
    if (ran === 0) return { status: "unchecked", reason: "no-code-run", trace: last.trace };
    const reported = typeof result.value.value === "number" ? result.value.value : parseNumber(computedText);
    const { value: computed, conflict } = reconcileWithSandbox(reported, lastCodeNumber(result.runs.flatMap((run) => run.codeExecutions ?? [])));
    // What the model says its answer is and what its code printed disagree: neither is trusted.
    if (conflict) return { status: "unchecked", reason: "check-failed", trace: last.trace };
    if (computed === undefined) return { status: "unchecked", reason: "check-failed", trace: last.trace };
    // The same number in another unit ("19 cm" against "19 m") is a different answer.
    const computedUnit = result.value.unit ?? (typeof result.value.value === "string" ? unitOfAnswer(computedText) : null);
    const sameNumber = numbersMatch(stated, computed, CHECK_TOLERANCE) && !unitsDisagree(unitOfAnswer(bare!), computedUnit);
    const shown = result.value.unit && !computedText.includes(result.value.unit) ? `${computedText} ${result.value.unit}` : computedText;
    return sameNumber
      ? { status: "confirmed", computed: shown, trace: last.trace }
      : { status: "mismatch", computed: shown, trace: last.trace };
  } catch (error) {
    if (signal?.aborted) throw error;
    return { status: "unchecked", reason: "check-failed" };
  }
}

/** The solution from what the cloud wrote, once checked. Used for a live run and for one that waited in the queue. */
export async function finishSolution(kernel: Kernel, question: string, result: DoneResult, signal?: AbortSignal): Promise<Solution> {
  const answer = answerOf(result.text);
  return { text: result.text.trim(), answer, trace: result.trace, check: await checkAnswer(kernel, question, answer, signal) };
}

export async function solve(kernel: Kernel, question: string, signal?: AbortSignal): Promise<SolveOutcome> {
  try {
    const result = await kernel.run(solveTask(question, signal));
    if (result.status === "queued") return { status: "queued", jobId: result.jobId };
    return { status: "solution", solution: await finishSolution(kernel, question, result, signal) };
  } catch (error) {
    if (error instanceof KernelError) return { status: "blocked", code: error.code };
    if (signal?.aborted) throw error;
    return { status: "failed" };
  }
}
