import { z } from "zod";
import { LOW_CONFIDENCE_THRESHOLD, runStructured, type Kernel, type StayReason, type Task, type TaskWait, type Trace } from "@learning-os/kernel";
import type { Concept } from "@learning-os/schema";
import teachBack from "../../../../../../prompts/tutor/teach-back.json";
import { COMMON, PromptFileSchema, clip, dataPart } from "@/kernel/tutor/tutorPrompts";
import { isEnglish } from "@/kernel/tutor/tutorTasks";
import { squash } from "./hintLeak";

/**
 * Teach-back (S5.4). The learner explains a concept in their own words (typed, dictated or handwritten and read back). The
 * device compares it with the pack's key points through the Kernel (`teachback`): for each point, covered, missed or wrong,
 * with a nudge instead of the answer, and one follow-up question. Coverage only, never style. A grade the device is unsure
 * of moves to the cloud by the handoff policy, like a written answer. The result becomes one `answered` study event so
 * mastery moves only when the learner model records it.
 */

const TEACH = PromptFileSchema.extend({ template: z.string().min(1) }).parse(teachBack);

export const MAX_KEY_POINTS = 6;
export const EXPLANATION_LIMIT_CHARS = 6_000;

/** Strip Markdown and formula marks so a sentence reads as plain words. */
function plain(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`>#]+/g, "")
    .replace(/\$([^$]*)\$/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

const sentences = (text: string): string[] =>
  plain(text)
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 20 && s.length <= 240);

/**
 * What the learner should cover. A pack that lists key points for the concept uses them; an older pack has none, so they are
 * the concept's summary and the leading sentences of its simple explanation, which is what the pack itself says first.
 */
export function keyPointsOf(concept: Pick<Concept, "summary" | "explanations" | "keyPoints">): string[] {
  const own = (concept.keyPoints ?? []).map((p) => plain(p)).filter(Boolean);
  if (own.length > 0) return own.slice(0, MAX_KEY_POINTS);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const sentence of [...sentences(concept.summary), ...sentences(concept.explanations.simple)]) {
    const key = squash(sentence);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(sentence);
    if (out.length === MAX_KEY_POINTS) break;
  }
  if (out.length === 0) out.push(plain(concept.summary) || concept.explanations.simple.slice(0, 200));
  return out;
}

export type PointStatus = "covered" | "missed" | "wrong";

/** The shape the model must return for `count` key points: every point once, in any order. */
export function teachBackSchemaFor(count: number) {
  const point = z.object({ n: z.number().int().min(1).max(count), status: z.enum(["covered", "missed", "wrong"]), reason: z.string().trim().min(1).max(400) });
  return z
    .preprocess(dropStrayPoints(count), z.object({ points: z.array(point).min(1), followUp: z.string().trim().min(3).max(300), confidence: z.number().min(0).max(1) }))
    .superRefine((value, ctx) => {
      const seen = new Set<number>();
      value.points.forEach((p, i) => {
        if (seen.has(p.n)) ctx.addIssue({ code: "custom", path: ["points", i, "n"], message: `key point ${p.n} appears twice` });
        seen.add(p.n);
      });
      for (let n = 1; n <= count; n += 1) if (!seen.has(n)) ctx.addIssue({ code: "custom", path: ["points"], message: `key point ${n} is missing` });
    });
}

/**
 * A small device model sometimes grades more points than it was given (it invents a "point 5" of 4) or one point twice. Those
 * extra entries answer nothing the learner asked, so they are dropped before the check, a repeat is dropped only when it agrees with the first;
 * what is still wrong (a key point left out, a bad status, a repeat that disagrees) still fails and is repaired or moved by the Kernel as before.
 */
function dropStrayPoints(count: number) {
  return (raw: unknown): unknown => {
    if (typeof raw !== "object" || raw === null || !Array.isArray((raw as { points?: unknown }).points)) return raw;
    const first = new Map<number, unknown>();
    const points = (raw as { points: unknown[] }).points.filter((p) => {
      const entry = p as { n?: unknown; status?: unknown } | null;
      const n = entry?.n;
      // Not a whole number: left for the schema to refuse, as before.
      if (typeof n !== "number" || !Number.isInteger(n)) return true;
      if (n < 1 || n > count) return false;
      if (!first.has(n)) {
        first.set(n, entry?.status);
        return true;
      }
      // A repeat that says the same thing adds nothing; one that disagrees is kept so the check fails and the answer is repaired.
      return first.get(n) !== entry?.status;
    });
    return { ...(raw as object), points };
  };
}

export type RawTeachBack = z.infer<ReturnType<typeof teachBackSchemaFor>>;

export function teachBackJsonSchema(): Record<string, unknown> {
  const schema = z.toJSONSchema(
    z.object({ points: z.array(z.object({ n: z.number(), status: z.enum(["covered", "missed", "wrong"]), reason: z.string() })), followUp: z.string(), confidence: z.number() }),
  ) as Record<string, unknown>;
  delete schema.$schema;
  return schema;
}

export interface TeachBackInput {
  conceptTitle: string;
  summary: string;
  keyPoints: readonly string[];
  explanation: string;
  language: string;
  signal?: AbortSignal;
  /** Keep the explanation on the device whatever happens. */
  privacy?: "device-only";
  /** The learner chose the cloud (for a check the device was unsure of). */
  cloud?: boolean;
  /** Told when the cloud did not answer and the device is checking instead, so the screen can say so. */
  onWait?: (wait: TaskWait | undefined) => void;
}

export function teachBackTask(input: TeachBackInput): Task {
  const points = input.keyPoints.map((p, i) => `${i + 1}. ${p}`).join("\n");
  return {
    kind: "teachback",
    system: `${COMMON.system}\n\n${TEACH.system}`,
    parts: [
      { type: "text", text: TEACH.template },
      dataPart("CONCEPT", clip(`${input.conceptTitle}\n${input.summary}`, 1_500)),
      dataPart("KEY POINTS", clip(points, 3_000)),
      dataPart("EXPLANATION", clip(input.explanation, EXPLANATION_LIMIT_CHARS)),
    ],
    maxOutputTokens: TEACH.maxOutputTokens ?? 600,
    // In the cloud the model's own thinking counts against the limit: 600 left "Check with the cloud" with no answer (MAX_TOKENS, found on credits day). Same as grading (MD-394).
    cloudMaxOutputTokens: 2_048,
    schema: teachBackJsonSchema(),
    // Offline with no local model the explanation waits in the queue (S5.4 "Queued"); with a model it runs here.
    queueIfOffline: true,
    signal: input.signal,
    ...(input.onWait ? { onWait: input.onWait } : {}),
    ...(input.privacy ? { privacy: input.privacy } : {}),
    ...(isEnglish(input.language) ? {} : { needs: ["non-english" as const] }),
    ...(input.cloud ? { escalation: "low-confidence" as const } : {}),
  };
}

let teachBackWarmed = false;
let warming: Promise<void> | null = null;
/**
 * Load the on-device model session the teach-back check will use. The adapter keeps one model instance per request shape
 * (schema and output limit included), so the page's own warm-up, which has neither, leaves this one cold: the first check
 * paid for creating the session and the response constraint (about a minute on a slow start). A warm-up of the same shape,
 * run once per page when the device is ready, moves that cost off the check. Device-only, never counted, failures ignored.
 */
export async function warmTeachBack(kernel: Kernel): Promise<void> {
  if (teachBackWarmed) return;
  const real = teachBackTask({ conceptTitle: "Warm-up", summary: "Warm-up.", keyPoints: ["Warm-up."], explanation: "Warm-up.", language: "en" });
  // Only when the real check would run on this device now: never to warm the cloud, never a download.
  const decision = kernel.plan(real);
  if (decision.action !== "run" || decision.target !== "device") return;
  teachBackWarmed = true;
  const { queueIfOffline: _queue, ...rest } = real;
  void _queue;
  warming = kernel
    .run({ ...rest, kind: "warmup", warmFor: "teachback" })
    .then(() => undefined)
    .catch(() => {
      teachBackWarmed = false;
    })
    .finally(() => {
      warming = null;
    });
  await warming;
}

export interface CheckedPoint {
  n: number;
  /** The pack's key point. The screen shows it for a covered point and only on request for a missed or wrong one. */
  point: string;
  status: PointStatus;
  reason: string;
}

export interface TeachBackResult {
  points: CheckedPoint[];
  followUp: string;
  confidence: number;
  lowConfidence: boolean;
  covered: number;
  total: number;
  allCovered: boolean;
  /** What the learner model records for this attempt. */
  outcome: "correct" | "partial" | "incorrect";
}

export const NUDGE = "This key point isn't in your explanation yet.";

/** Common words that carry no meaning of their own, per language (the pack's language, by its base code). Others fall back to English. */
const STOP_WORDS: Record<string, Set<string>> = {
  en: new Set("that this with from have they their there which would could should about into than then them these those what when where your also been were will does just very more most some such only over under".split(" ")),
  es: new Set("para como pero porque cuando donde este esta estos estas esos esas tiene tienen sobre entre desde hasta también todo todos muy más menos cada otro otra otros otras puede pueden".split(" ")),
  fr: new Set("pour dans avec sans mais comme quand donc cette ceux celle celles leur leurs nous vous elle elles sont était être avoir fait plus moins tout tous très aussi entre depuis".split(" ")),
  de: new Set("dass oder aber wenn weil dann auch noch sind sein eine einer einem einen eines dieser diese dieses diesem nicht mehr sehr kann können wird werden durch über unter zwischen".split(" ")),
  pt: new Set("para como mas porque quando onde este esta estes estas esse essa isso também todo todos muito mais menos cada outro outra outros outras pode podem entre desde".split(" ")),
};
const stopFor = (language = "en"): Set<string> => STOP_WORDS[language.toLowerCase().split(/[-_]/)[0] ?? "en"] ?? STOP_WORDS.en!;
const tokens = (text: string): string[] => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(/\s+/).filter(Boolean);
/** The words that carry meaning, cut to five letters so "reflects", "reflected" and "reflection" are one. */
const stems = (text: string, language?: string): Set<string> => {
  const stop = stopFor(language);
  return new Set(tokens(text).filter((w) => w.length >= 4 && !stop.has(w)).map((w) => w.slice(0, 5)));
};

/**
 * Would this nudge hand over the key point it is about? It does when it repeats the point word for word, copies a run of five
 * of its words, or says nearly all of its meaning-carrying words ("mitochondria release energy by oxidising glucose" restated
 * in another order). A nudge that does is replaced by a plain line.
 */
export function safeReason(reason: string, point: string, status: PointStatus, language?: string): string {
  return status !== "covered" && givesAway(reason, point, language) ? NUDGE : reason;
}

function givesAway(text: string, point: string, language?: string): boolean {
  const flat = squash(text);
  const target = squash(point);
  if (target.length >= 12 && flat.includes(target)) return true;
  const r = tokens(text);
  const p = tokens(point);
  const padded = ` ${r.join(" ")} `;
  for (let i = 0; i + 5 <= p.length; i += 1) if (padded.includes(` ${p.slice(i, i + 5).join(" ")} `)) return true;
  const need = stems(point, language);
  if (need.size >= 4) {
    const have = stems(text, language);
    let hit = 0;
    for (const w of need) if (have.has(w)) hit += 1;
    if (hit / need.size >= 0.75) return true;
  }
  return false;
}

export const FOLLOW_UP_FALLBACK = "Can you give an example of this, in your own words?";

/**
 * The follow-up question to show. It is the model's, unless it is empty or states a key point the learner has not covered yet
 * (a question that answers itself): then it is a plain one that carries no key point.
 */
export function safeFollowUp(followUp: string, points: readonly CheckedPoint[], language?: string): string {
  const text = followUp.trim();
  if (!text) return FOLLOW_UP_FALLBACK;
  return points.some((p) => p.status !== "covered" && givesAway(text, p.point, language)) ? FOLLOW_UP_FALLBACK : text;
}

/** An explanation shorter than this many words is not an explanation: nothing is checked, and the learner is asked for more. */
export const MIN_EXPLANATION_WORDS = 5;
const WORDS_PER_POINT = 3;
/**
 * Words in a text. Languages written without spaces (Chinese, Japanese, Thai) have no blanks between words, so the browser's
 * own word segmenter counts them; without one, a run of such letters counts one word per two characters.
 */
export function wordCount(text: string): number {
  try {
    const seg = new Intl.Segmenter(undefined, { granularity: "word" });
    let n = 0;
    for (const part of seg.segment(text)) if (part.isWordLike) n += 1;
    return n;
  } catch {
    return tokens(text).reduce((sum, w) => sum + (/[฀-๿぀-ヿ㐀-鿿]/.test(w) ? Math.ceil(w.length / 2) : 1), 0);
  }
}
export const tooShort = (text: string): boolean => wordCount(text) < MIN_EXPLANATION_WORDS;

export function outcomeOf(covered: number, total: number, anyWrong: boolean): TeachBackResult["outcome"] {
  if (total > 0 && covered === total && !anyWrong) return "correct";
  return covered === 0 ? "incorrect" : "partial";
}

/** How much of a key point the explanation says in its own words: the share of the point's meaning-carrying words it uses. */
export function matchStrength(point: string, explanation: string, language?: string): number {
  const need = stems(point, language);
  if (need.size === 0) return 0;
  const have = stems(explanation, language);
  let hit = 0;
  for (const w of need) if (have.has(w)) hit += 1;
  return hit / need.size;
}

const ONES: Record<string, number> = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const UNSPACED = /[฀-๿぀-ヿ㐀-鿿]/;
const canon = (n: number): string => String(Number(n.toFixed(6)));

/**
 * The numbers a text states, each as its value, so "six", "6" and "6.0" are one, "1/2", "0.5" and "0,5" are one, and "1,000"
 * is "1000". English number words are read for English text only. Anything else is left alone, so a language this cannot read
 * is never failed for it (see `unsupported`).
 */
export function numbersIn(text: string, language?: string, countOne = false): Set<string> {
  const out = new Set<string>();
  let rest = text.toLowerCase().replace(/(\d),(?=\d{3}(?!\d))/g, "$1").replace(/(\d),(\d{1,2})(?!\d)/g, "$1.$2");
  rest = rest.replace(/(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/g, (_, a: string, b: string) => {
    if (Number(b) !== 0) out.add(canon(Number(a) / Number(b)));
    return " ";
  });
  for (const m of rest.matchAll(/\d+(?:\.\d+)?/g)) out.add(canon(Number(m[0])));
  if ((language ?? "en").toLowerCase().startsWith("en")) {
    const words = rest.replace(/[^a-z]+/g, " ").trim().split(/\s+/);
    for (let i = 0; i < words.length; i += 1) {
      const w = words[i]!;
      if (w === "half") out.add("0.5");
      else if (w in TENS) {
        const next = words[i + 1];
        const unit = next !== undefined && next in ONES && ONES[next]! >= 1 && ONES[next]! <= 9;
        out.add(canon(TENS[w]! + (unit ? ONES[next]! : 0)));
        if (unit) i += 1;
      } else if (w === "one") {
        // "one" is as often a pronoun ("one side", "no one") as a number: it is read in the learner's explanation only, never as a number the key point asks for.
        if (countOne) out.add("1");
      } else if (w in ONES) out.add(canon(ONES[w]!));
    }
  }
  return out;
}

/**
 * A "covered" grade the explanation cannot back up. A key point that carries numbers ("take away 3 from both sides, so
 * x = 4") is not covered by an explanation that shares none of them and none of its words ("subtract 6"): whatever the model
 * said, that is a different step. A paraphrase with no numbers in the point is left to the model.
 */
function unsupported(point: string, explanation: string, language?: string): boolean {
  // Scripts written without spaces (Chinese, Japanese, Thai) spell numbers in ways this does not read: leave those to the model.
  if (UNSPACED.test(explanation) || UNSPACED.test(point)) return false;
  const nums = numbersIn(point, language);
  if (nums.size === 0) return false;
  const said = numbersIn(explanation, language, true);
  for (const n of nums) if (said.has(n)) return false;
  return matchStrength(point, explanation, language) === 0;
}

/**
 * The result for the model's grades. With the `explanation`, a few words cannot cover many points: each point covered needs
 * about three words to say it in, so a one-line explanation never scores "all covered" whatever the model said. When there are
 * more "covered" grades than that allows, the ones the explanation says most plainly stay covered (by `matchStrength`, then in
 * the pack's order); the rest become "missed".
 */
export function toTeachBack(keyPoints: readonly string[], raw: RawTeachBack, explanation?: string, language?: string): TeachBackResult {
  const byN = new Map(raw.points.map((p) => [p.n, p]));
  const allowed = explanation === undefined ? Infinity : tooShort(explanation) ? 0 : Math.max(1, Math.floor(wordCount(explanation) / WORDS_PER_POINT));
  const coveredIdx = keyPoints
    .map((_, i) => i)
    .filter((i) => byN.get(i + 1)!.status === "covered" && (explanation === undefined || !unsupported(keyPoints[i]!, explanation, language)));
  const keep = new Set(
    explanation === undefined
      ? coveredIdx
      : coveredIdx
          .map((i) => ({ i, strength: matchStrength(keyPoints[i]!, explanation, language) }))
          .sort((x, y) => y.strength - x.strength || x.i - y.i)
          .slice(0, Number.isFinite(allowed) ? allowed : coveredIdx.length)
          .map((x) => x.i),
  );
  const points = keyPoints.map<CheckedPoint>((point, i) => {
    const given = byN.get(i + 1)!;
    if (given.status === "covered" && !keep.has(i)) return { n: i + 1, point, status: "missed", reason: NUDGE };
    return { n: i + 1, point, status: given.status, reason: safeReason(given.reason, point, given.status, language) };
  });
  const covered = points.filter((p) => p.status === "covered").length;
  return {
    points,
    followUp: safeFollowUp(raw.followUp, points, language),
    confidence: raw.confidence,
    lowConfidence: raw.confidence < LOW_CONFIDENCE_THRESHOLD,
    covered,
    total: points.length,
    allCovered: covered === points.length,
    outcome: outcomeOf(covered, points.length, points.some((p) => p.status === "wrong")),
  };
}

export type TeachBackOutcome =
  | { status: "done"; result: TeachBackResult; trace: Trace; repaired: boolean; escalated: boolean }
  /** Offline with no local model: the explanation waits in the Kernel's queue on this device. */
  | { status: "queued"; jobId: string }
  /** The cloud check was asked for but the policy keeps it on the device: offline, device-only, or the allowance is used up. */
  | { status: "stayed"; why: StayReason };

/** A device check that has not finished by now is stopped and tried once more: a cold model session can stall for a minute, the retry is warm. */
export const DEVICE_ATTEMPT_MS = 25_000;

export class DeviceTimeout extends Error {
  constructor() {
    super("The on-device check took too long.");
    this.name = "DeviceTimeout";
  }
}

export interface CheckOptions {
  /** How long one on-device attempt may take before it is stopped and retried once. Default `DEVICE_ATTEMPT_MS`. */
  deviceAttemptMs?: number;
  /** Told when the first on-device attempt timed out and the retry begins, so the screen can say so. */
  onRetry?: () => void;
  /** Move to the cloud by itself when the device is unsure of its check. Default false. (Output still invalid after the repair, or no first word in time, move by the handoff policy whatever this says.) */
  autoEscalate?: boolean;
}

/**
 * Check an explanation through the Kernel. Throws `KernelError` when it may not run at all (allowance used up, device-only
 * with no model) and `StructuredOutputError` when the output is still unusable after the repair.
 */
export async function checkExplanation(kernel: Kernel, input: TeachBackInput, options: CheckOptions = {}): Promise<TeachBackOutcome> {
  const task = teachBackTask(input);
  if (input.cloud) {
    const moved = kernel.canEscalate(task, "low-confidence");
    if (!moved.escalate) return { status: "stayed", why: moved.why };
  }
  const schema = teachBackSchemaFor(input.keyPoints.length);
  const attemptMs = options.deviceAttemptMs ?? DEVICE_ATTEMPT_MS;
  const decision = kernel.plan(task);
  const onDevice = decision.action === "run" && decision.target === "device";
  /** A warm-up still loading the same model instance would hold the check's turn and eat its time limit: wait for it first (bounded). */
  const afterWarmUp = async () => {
    const pending = warming;
    if (!onDevice || !pending) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([pending, new Promise<void>((r) => (timer = setTimeout(r, attemptMs)))]);
    clearTimeout(timer);
  };
  /**
   * One structured run. Only its first model run, when that is on the device, is timed: a repair call or a move to the cloud
   * after it has its own limits and is never cut short by this one. The timer and the run race, so a model that ignores the
   * abort still ends the wait. A stop by the caller's own signal is not a timeout.
   */
  const attempt = async (t: Task) => {
    if (!onDevice || !(attemptMs > 0)) return runStructured(kernel, t, schema);
    const own = new AbortController();
    const stop = () => own.abort();
    input.signal?.addEventListener("abort", stop, { once: true });
    let calls = 0;
    const timed: Kernel = {
      ...kernel,
      run: (task, onChunk) => {
        calls += 1;
        if (calls > 1) return kernel.run(task, onChunk);
        let timer: ReturnType<typeof setTimeout> | undefined;
        const late = new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            own.abort();
            reject(new DeviceTimeout());
          }, attemptMs);
        });
        const run = kernel.run(task, onChunk);
        // If the timer wins, the run's later failure (the abort) is expected and must not surface as unhandled.
        run.catch(() => {});
        return Promise.race([run, late]).finally(() => clearTimeout(timer));
      },
    };
    try {
      return await runStructured(timed, { ...t, signal: own.signal }, schema);
    } catch (error) {
      if (error instanceof DeviceTimeout && input.signal?.aborted) throw new DOMException("Aborted", "AbortError");
      throw error;
    } finally {
      input.signal?.removeEventListener("abort", stop);
    }
  };
  await afterWarmUp();
  let first;
  try {
    first = await attempt(task);
  } catch (error) {
    if (!(error instanceof DeviceTimeout)) throw error;
    options.onRetry?.();
    first = await attempt(task);
  }
  if (first.status === "queued") return { status: "queued", jobId: first.jobId };
  const trace = first.runs[first.runs.length - 1]!.trace;
  const device = { status: "done" as const, result: toTeachBack(input.keyPoints, first.value, input.explanation, input.language), trace, repaired: first.repaired, escalated: false };
  if (!device.result.lowConfidence || !options.autoEscalate || input.cloud || trace.target !== "device") return device;
  if (!kernel.canEscalate(task, "low-confidence").escalate) return device;
  try {
    const second = await runStructured(kernel, { ...task, escalation: "low-confidence" }, schema);
    if (second.status === "queued") return device;
    return { status: "done", result: toTeachBack(input.keyPoints, second.value, input.explanation, input.language), trace: second.runs[second.runs.length - 1]!.trace, repaired: second.repaired, escalated: true };
  } catch {
    // The cloud could not check it either: the device's check stands.
    return device;
  }
}

/** A check that finished while the learner was away (queued offline): turn its text into a result, or null if unusable. */
export function parseQueuedCheck(keyPoints: readonly string[], text: string, extract: (text: string) => unknown, explanation?: string, language?: string): TeachBackResult | null {
  const parsed = teachBackSchemaFor(keyPoints.length).safeParse(extract(text));
  return parsed.success ? toTeachBack(keyPoints, parsed.data, explanation, language) : null;
}

/** How the check is described on the result: the meta line under "Your explanation". */
export type Via = "typed" | "spoken" | "spoken-cloud" | "written";
export const VIA_LABEL: Record<Via, string> = {
  typed: "Typed",
  spoken: "Spoken, cleaned up on this device",
  "spoken-cloud": "Spoken, cleaned up in the cloud",
  written: "Written, read on this device",
};
