import { z } from "zod";
import { LOW_CONFIDENCE_THRESHOLD, runStructured, wrongChecks, type CodeCheck, type CodePassage, type Kernel, type StayReason, type StructuredResult, type StructuredUsage, type Task, type TaskWait, type Trace } from "@learning-os/kernel";
import type { Question } from "@learning-os/schema";
import { buildGrade, buildHint, HINT_LIMITS } from "@/kernel/tutor/tutorPrompts";
import { isEnglish } from "@/kernel/tutor/tutorTasks";

/**
 * Grading a written answer against the pack's rubric. The device (or the cloud, when the device cannot) returns marks for
 * each criterion with a reason, one short piece of feedback naming the first thing that is wrong, and how sure it is. The
 * output is checked against a schema built from this question's rubric; bad output is repaired once and then refused, so the
 * screen never shows a raw error or a grade that does not match the rubric.
 */

/** Below this, the device is "not sure": the screen offers a cloud check. */
export const LOW_CONFIDENCE = LOW_CONFIDENCE_THRESHOLD;

type Rubric = NonNullable<Question["rubric"]>;

export type CriterionStatus = "met" | "partly" | "missed";

export interface GradedCriterion {
  id: string;
  description: string;
  available: number;
  marks: number;
  status: CriterionStatus;
  reason: string;
}

export interface Grade {
  criteria: GradedCriterion[];
  earned: number;
  available: number;
  feedback: string;
  /** The grader's confidence in its marks, 0 to 1 (not the learner's own). */
  confidence: number;
  outcome: "correct" | "partial" | "incorrect";
  lowConfidence: boolean;
  /** Where the model run behind this grade ran. Set by the screen's hook from the Kernel's trace. */
  ranOn?: "device" | "cloud";
}

const roundHalf = (n: number) => Math.round(n * 2) / 2;

/**
 * Deterministic tidying of what the model returned, before the checks: an id is matched to the rubric ignoring case and
 * surrounding space, and a criterion listed twice with the same marks is kept once. Two entries for one id that disagree on
 * the marks are left as they are: the checks refuse them, so the Kernel repairs or retries instead of guessing which was meant.
 */
export function tidyCriteria(rubric: Rubric, value: unknown): unknown {
  if (typeof value !== "object" || value === null || !Array.isArray((value as { criteria?: unknown }).criteria)) return value;
  const canonical = new Map(rubric.criteria.map((c) => [c.id.trim().toLowerCase(), c.id]));
  const kept: unknown[] = [];
  const marksOf = new Map<string, unknown>();
  for (const entry of (value as { criteria: unknown[] }).criteria) {
    if (typeof entry !== "object" || entry === null) {
      kept.push(entry);
      continue;
    }
    const e = entry as { id?: unknown; marks?: unknown };
    const id = typeof e.id === "string" ? (canonical.get(e.id.trim().toLowerCase()) ?? e.id) : e.id;
    if (typeof id === "string" && marksOf.has(id) && marksOf.get(id) === e.marks) continue;
    if (typeof id === "string") marksOf.set(id, marksOf.has(id) ? NaN : e.marks);
    kept.push({ ...e, id });
  }
  return { ...(value as object), criteria: kept };
}

/** The shape the model must return for this rubric: every criterion once, marks within its limit. */
export function gradeSchemaFor(rubric: Rubric) {
  const byId = new Map(rubric.criteria.map((c) => [c.id, c]));
  const shape = z
    .object({
      criteria: z
        .array(
          z.object({
            id: z.string().min(1),
            marks: z.number().min(0),
            reason: z.string().trim().min(1).max(500),
          }),
        )
        .min(1),
      feedback: z.string().trim().min(1).max(600),
      confidence: z.number().min(0).max(1),
    })
    .superRefine((value, ctx) => {
      const seen = new Set<string>();
      value.criteria.forEach((c, i) => {
        const limit = byId.get(c.id);
        if (!limit) ctx.addIssue({ code: "custom", path: ["criteria", i, "id"], message: `"${c.id}" is not a criterion of this rubric` });
        else if (c.marks > limit.marks) ctx.addIssue({ code: "custom", path: ["criteria", i, "marks"], message: `at most ${limit.marks} marks for "${c.id}"` });
        if (seen.has(c.id)) ctx.addIssue({ code: "custom", path: ["criteria", i, "id"], message: `"${c.id}" appears twice` });
        seen.add(c.id);
      });
      for (const id of byId.keys()) {
        if (!seen.has(id)) ctx.addIssue({ code: "custom", path: ["criteria"], message: `the criterion "${id}" is missing` });
      }
    });
  return z.preprocess((value) => tidyCriteria(rubric, value), shape) as unknown as typeof shape;
}

export type RawGrade = z.infer<ReturnType<typeof gradeSchemaFor>>;

/** The JSON Schema sent to the model so the device can constrain its output (Prompt API `responseConstraint`). */
export function gradeJsonSchema(): Record<string, unknown> {
  const schema = z.toJSONSchema(
    z.object({
      criteria: z.array(z.object({ id: z.string(), marks: z.number(), reason: z.string() })),
      feedback: z.string(),
      confidence: z.number(),
    }),
  ) as Record<string, unknown>;
  delete schema.$schema;
  return schema;
}

/** Turn the model's marks into what the screen shows, in the rubric's own order, with marks never above the limit. */
export function toGrade(rubric: Rubric, raw: RawGrade): Grade {
  const given = new Map(raw.criteria.map((c) => [c.id, c]));
  const criteria = rubric.criteria.map<GradedCriterion>((c) => {
    const answer = given.get(c.id)!;
    const marks = Math.min(c.marks, roundHalf(answer.marks));
    return {
      id: c.id,
      description: c.description,
      available: c.marks,
      marks,
      status: marks >= c.marks ? "met" : marks <= 0 ? "missed" : "partly",
      reason: answer.reason,
    };
  });
  const earned = criteria.reduce((sum, c) => sum + c.marks, 0);
  const available = criteria.reduce((sum, c) => sum + c.available, 0);
  return {
    criteria,
    earned,
    available,
    feedback: raw.feedback,
    confidence: raw.confidence,
    outcome: earned >= available ? "correct" : earned <= 0 ? "incorrect" : "partial",
    lowConfidence: raw.confidence < LOW_CONFIDENCE,
  };
}

export type GradeResult =
  | { status: "done"; grade: Grade; trace: Trace; repaired: boolean; /** Model calls and tokens spent, repairs included. */ usage: StructuredUsage }
  | { status: "queued"; jobId: string }
  /** The cloud check was asked for but the policy keeps the grade on the device: offline, or a device-only workspace. */
  | { status: "stayed"; why: StayReason };

export interface GradeOptions {
  /** The learner chose the cloud (for example to check a grade the device was unsure of). */
  cloud?: boolean;
  /** Keep the answer on the device whatever happens (the Hybrid Lab measures the device on its own). */
  privacy?: "device-only";
  signal?: AbortSignal;
  /** Told when the cloud did not answer and the device is grading instead, so the screen can say so. */
  onWait?: (wait: TaskWait | undefined) => void;
  language: string;
  /** The pack passages the Kernel may search for the one that bears on the question (checked in code, before the model runs). */
  passages?: CodePassage[];
}

/** The line shown while a written answer is being graded. The target is where the Kernel would run it now. */
export function gradingStatusLine(planned: "device" | "cloud" | "other"): string {
  if (planned === "device") return "Checking against the rubric on this device…";
  if (planned === "cloud") return "Asking the cloud…";
  return "Checking against the rubric…";
}

/** The Kernel task that grades one written answer. */
export function gradeTask(question: Question, answer: string, options: GradeOptions): Task {
  const request = buildGrade({ stem: question.stem, rubric: question.rubric!.criteria, reference: question.answer, answer });
  const needs: NonNullable<Task["needs"]> = [];
  if (!isEnglish(options.language)) needs.push("non-english");
  return {
    kind: "grade",
    system: request.system,
    parts: request.parts,
    maxOutputTokens: request.maxOutputTokens,
    // In the cloud the model's own thinking counts against the limit: 700 left some grades cut off midway (INVALID_JSON, MD-394).
    cloudMaxOutputTokens: 2_048,
    schema: gradeJsonSchema(),
    // In plain code, before the model: the sums and conversions in the answer, and the passage that bears on the question.
    codeChecks: { learnerText: answer, ...(options.passages?.length ? { lookup: { query: question.stem, passages: options.passages } } : {}) },
    // A grade has no screen to come back to if it waits in the queue, so offline it stops and the answer is kept instead.
    queueIfOffline: false,
    signal: options.signal,
    ...(options.onWait ? { onWait: options.onWait } : {}),
    ...(options.privacy ? { privacy: options.privacy } : {}),
    ...(needs.length > 0 ? { needs } : {}),
    // Asked for the cloud (or the setting did): the device was unsure, so the policy moves it, and says why in the trace.
    ...(options.cloud ? { escalation: "low-confidence" as const } : {}),
  };
}

/**
 * Grade a written answer through the Kernel. Throws `KernelError` when the task may not run (offline, no model and device-only,
 * allowance used up) and `StructuredOutputError` when the output is still unusable after one repair.
 */
export async function gradeAnswer(kernel: Kernel, question: Question, answer: string, options: GradeOptions): Promise<GradeResult> {
  const task = gradeTask(question, answer, options);
  if (options.cloud) {
    const moved = kernel.canEscalate(task, "low-confidence");
    if (!moved.escalate) return { status: "stayed", why: moved.why };
  }
  const result: StructuredResult<RawGrade> = await runStructured(kernel, task, gradeSchemaFor(question.rubric!));
  if (result.status === "queued") return { status: "queued", jobId: result.jobId };
  const trace = result.runs[result.runs.length - 1]!.trace;
  return { status: "done", grade: toGrade(question.rubric!, result.value), trace, repaired: result.repaired, usage: result.usage };
}

// ------------------------------------------------------------------ hints

export interface HintTaskInput {
  question: Question;
  attempt: string;
  earlierHints: string[];
  language: string;
  signal?: AbortSignal;
  onWait?: (wait: TaskWait | undefined) => void;
  passages?: CodePassage[];
}

/** The Kernel task that writes one hint for a wrong attempt. The text it returns must still pass `chooseHint`. */
export function hintTask(input: HintTaskInput): Task {
  const request = buildHint({
    questionType: input.question.type,
    stem: input.question.stem,
    attempt: input.attempt,
    earlierHints: input.earlierHints,
    answerKey: input.question.answer,
  });
  return {
    kind: "hint",
    system: request.system,
    parts: request.parts,
    maxOutputTokens: request.maxOutputTokens,
    queueIfOffline: false,
    signal: input.signal,
    ...(input.onWait ? { onWait: input.onWait } : {}),
    // Checked in code: the sums in the attempt before the model runs, the passage that bears on the question, and the sums in the hint after.
    codeChecks: { learnerText: input.attempt, ...(input.passages?.length ? { lookup: { query: input.question.stem, passages: input.passages } } : {}) },
    ...(isEnglish(input.language) ? {} : { needs: ["non-english" as const] }),
  };
}

/** A hint is short: anything much longer than asked is cut at a sentence so a rambling model cannot flood the panel. */
export function tidyHint(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  const words = flat.split(" ");
  if (words.length <= HINT_LIMITS.maxWords * 2) return flat;
  const cut = words.slice(0, HINT_LIMITS.maxWords * 2).join(" ");
  const stop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "));
  return stop > cut.length * 0.5 ? cut.slice(0, stop + 1) : `${cut}…`;
}

/** Whether code found a wrong sum or conversion in the hint the model wrote. Such a hint is not shown. */
export const hintHasWrongSum = (checks: readonly CodeCheck[] | undefined): boolean => wrongChecks(checks).some((c) => c.stage === "after");
