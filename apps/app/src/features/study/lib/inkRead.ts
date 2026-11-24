import { z } from "zod";
import { LOW_CONFIDENCE_THRESHOLD, runStructured, type Kernel, type StayReason, type Task, type Trace } from "@learning-os/kernel";
import ink from "../../../../../../prompts/tutor/ink-read.json";
import { COMMON, PromptFileSchema } from "@/kernel/tutor/tutorPrompts";

/**
 * Reading handwriting (S5.1). The picture of the learner's page goes to the Kernel as a `grade.ink` task: it starts on the
 * device, and moves to the cloud when the device's answer is unusable or unsure and the policy allows it (never offline, never
 * under a device-only policy). The result is lines of text with a confidence each. The learner confirms or fixes them, and only
 * the confirmed lines are marked (a plain `grade` task), so a misread never reaches a mark unseen.
 */

const INK = PromptFileSchema.extend({ template: z.string().min(1) }).parse(ink);

export const InkReadSchema = z
  .object({
    readable: z.boolean(),
    lines: z.array(z.object({ text: z.string().trim().min(1).max(400), confidence: z.number().min(0).max(1) })).max(40),
  })
  .superRefine((value, ctx) => {
    if (value.readable && value.lines.length === 0) ctx.addIssue({ code: "custom", path: ["lines"], message: 'readable is true but there are no lines; set "readable" to false when nothing can be read' });
  });
export type InkRead = z.infer<typeof InkReadSchema>;

export function inkJsonSchema(): Record<string, unknown> {
  const schema = z.toJSONSchema(z.object({ readable: z.boolean(), lines: z.array(z.object({ text: z.string(), confidence: z.number() })) })) as Record<string, unknown>;
  delete schema.$schema;
  return schema;
}

export interface InkImage {
  mimeType: "image/png" | "image/jpeg";
  base64: string;
}

export interface ReadOptions {
  /** The learner chose the cloud (for example "Ask the cloud to read it"). */
  cloud?: boolean;
  /** Keep the picture on the device whatever happens (the Hybrid Lab's device arm). */
  privacy?: "device-only";
  /** Move to the cloud by itself when the device is unsure of a read it did make. Default false. (Output that is still invalid after the repair, or no first word in time, move by the handoff policy for every kind, whatever this says.) */
  autoEscalate?: boolean;
  signal?: AbortSignal;
}

export function readInkTask(image: InkImage, options: Pick<ReadOptions, "cloud" | "privacy" | "signal"> = {}): Task {
  return {
    kind: "grade.ink",
    system: `${COMMON.system}\n\n${INK.system}`,
    parts: [
      { type: "text", text: INK.template },
      { type: "image", mimeType: image.mimeType, base64: image.base64 },
    ],
    maxOutputTokens: INK.maxOutputTokens ?? 700,
    schema: inkJsonSchema(),
    // Reading has no screen to come back to if it waits, so offline it stops and the typed answer is offered.
    queueIfOffline: false,
    signal: options.signal,
    ...(options.privacy ? { privacy: options.privacy } : {}),
    ...(options.cloud ? { escalation: "low-confidence" as const } : {}),
  };
}

export interface ReadLine {
  text: string;
  confidence: number;
  /** The model was unsure of this line. */
  hard: boolean;
}

export type ReadOutcome =
  | {
      status: "done";
      /** False when the model said it could not read any writing. */
      readable: boolean;
      lines: ReadLine[];
      /** The line numbers (from 1) that are hard to read. */
      hardLines: number[];
      /** A read that is still unsure, so the screen says so and offers the cloud or typing. */
      unsure: boolean;
      trace: Trace;
      repaired: boolean;
      /** The first (device) read was unusable or unsure and the cloud read replaced it. */
      escalated: boolean;
    }
  | { status: "queued" }
  /** The cloud read was asked for but the policy keeps it on the device: offline, device-only, or the allowance is used up. */
  | { status: "stayed"; why: StayReason };

const toLines = (value: InkRead): ReadLine[] => value.lines.map((l) => ({ text: l.text, confidence: l.confidence, hard: l.confidence < LOW_CONFIDENCE_THRESHOLD }));

/** The text that is marked: the confirmed lines, blank ones dropped, one per line. */
export const answerFromLines = (lines: readonly string[]): string =>
  lines
    .map((l) => l.trim())
    .filter(Boolean)
    .join("\n");

async function readOnce(kernel: Kernel, task: Task) {
  const result = await runStructured(kernel, task, InkReadSchema);
  if (result.status === "queued") return null;
  return { value: result.value, trace: result.runs[result.runs.length - 1]!.trace, repaired: result.repaired };
}

function outcomeOf(read: NonNullable<Awaited<ReturnType<typeof readOnce>>>, escalated: boolean): Extract<ReadOutcome, { status: "done" }> {
  const lines = toLines(read.value);
  const hardLines = lines.flatMap((l, i) => (l.hard ? [i + 1] : []));
  return { status: "done", readable: read.value.readable, lines, hardLines, unsure: !read.value.readable || hardLines.length > 0, trace: read.trace, repaired: read.repaired, escalated };
}

/**
 * Read a handwritten page through the Kernel. Throws `KernelError` when the task may not run at all (offline with no model,
 * allowance used up) and `StructuredOutputError` when the output is still unusable after the repair and any move to the cloud.
 * A device read that is unreadable or unsure moves to the cloud only when `autoEscalate` is set and the policy allows it; if
 * that cloud read fails, the device read is kept.
 */
export async function readInk(kernel: Kernel, image: InkImage, options: ReadOptions = {}): Promise<ReadOutcome> {
  const task = readInkTask(image, options);
  if (options.cloud) {
    const moved = kernel.canEscalate(task, "low-confidence");
    if (!moved.escalate) return { status: "stayed", why: moved.why };
  }
  const first = await readOnce(kernel, task);
  if (!first) return { status: "queued" };
  const device = outcomeOf(first, false);
  if (!device.unsure || !options.autoEscalate || options.cloud || first.trace.target !== "device") return device;
  if (!kernel.canEscalate(task, "low-confidence").escalate) return device;
  try {
    const second = await readOnce(kernel, { ...task, escalation: "low-confidence" });
    if (!second) return device;
    const cloud = outcomeOf(second, true);
    // A cloud read that could not read it either does not replace a device read that found something.
    return cloud.readable || !device.readable ? cloud : device;
  } catch {
    return device;
  }
}
