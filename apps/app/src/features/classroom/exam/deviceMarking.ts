import type { Kernel } from "@learning-os/kernel";
import type { Question } from "@learning-os/schema";
import { gradeAnswer, gradeTask } from "@/features/study/lib/grading";
import { isWritten } from "./select";
import type { ProvisionalMark } from "./scoring";

/**
 * Provisional marks for written test answers, on the learner's device only. Every call is the Kernel's `grade` task with
 * `privacy: "device-only"`, so a test answer is never sent to the cloud, whatever the allowance or the Policy says. A device
 * with no local model (every phone) gets no provisional marks at all and the teacher marks the written answers.
 */

export interface DeviceMarking {
  /** True when this device could run the grade task locally. */
  hadLocalModel: boolean;
  grades: Record<string, ProvisionalMark>;
}

/** Can this device mark written answers by itself right now? */
export function canMarkOnDevice(kernel: Kernel | null, sample: Question, language: string): boolean {
  if (!kernel) return false;
  const plan = kernel.plan(gradeTask(sample, "answer", { language, privacy: "device-only" }));
  return plan.action === "run" && plan.target === "device";
}

/** Mark every non-empty written answer. One that cannot be marked (bad output, the model stopped) is left for the teacher. */
export async function markWrittenOnDevice(
  kernel: Kernel | null,
  questions: readonly Question[],
  answers: Record<string, string>,
  language: string,
  signal?: AbortSignal,
): Promise<DeviceMarking> {
  const written = questions.filter((q) => isWritten(q) && q.rubric && (answers[q.id] ?? "").trim() !== "");
  const sample = questions.find((q) => isWritten(q) && q.rubric);
  if (!sample || !canMarkOnDevice(kernel, sample, language)) return { hadLocalModel: false, grades: {} };
  const grades: Record<string, ProvisionalMark> = {};
  for (const q of written) {
    if (signal?.aborted) break;
    try {
      const result = await gradeAnswer(kernel!, q, answers[q.id]!, { language, privacy: "device-only", signal });
      if (result.status !== "done") continue;
      grades[q.id] = {
        earned: result.grade.earned,
        available: result.grade.available,
        confidence: result.grade.confidence,
        feedback: result.grade.feedback,
        criteria: result.grade.criteria.map((c) => ({ id: c.id, marks: c.marks, reason: c.reason })),
        target: result.trace.target,
      };
    } catch {
      // This answer stays unmarked on the device; it still goes to the teacher.
    }
  }
  return { hadLocalModel: true, grades };
}
