import { useCallback, useEffect, useRef, useState } from "react";
import { KernelError, StructuredOutputError, type CodePassage, type RunTarget, type Trace } from "@learning-os/kernel";
import type { Question } from "@learning-os/schema";
import { trackedKernel } from "@/kernel/runtime";
import { isFallback } from "@/kernel/fallbackNote";
import { autoCloudCheck } from "./cloudCheckSetting";
import { gradeAnswer, gradeTask, type Grade } from "./grading";

/** What the screen shows for a written answer, from "Check" to the graded rubric. */
export type GradeUi =
  | { status: "idle" }
  | { status: "checking"; target: RunTarget; fellBack?: boolean }
  | { status: "graded"; grade: Grade; trace: Trace; cloud: CloudCheck }
  /** The output failed validation after one repair try. */
  | { status: "failed" }
  /** Nothing can grade it now (offline with no local model). The answer is kept. */
  | { status: "unavailable"; why: "offline" | "allowance" | "device-only" | "no-model" };

/** The state of "Check with the cloud" on a graded answer. */
export type CloudCheck = "idle" | "checking" | "unavailable" | "failed" | "done";

function whyUnavailable(error: KernelError): Extract<GradeUi, { status: "unavailable" }>["why"] {
  switch (error.code) {
    case "OFFLINE":
      return "offline";
    case "CLOUD_LIMIT_REACHED":
      return "allowance";
    case "NEEDS_LOCAL_MODEL":
    case "NEEDS_CLOUD_BUT_DEVICE_ONLY":
    case "TOO_LARGE_FOR_DEVICE":
      return "device-only";
  }
}

/**
 * Grades one written answer through the Kernel, and re-grades it in the cloud on request. Every call is `gradeAnswer`, so
 * routing, the schema and the one repair try are the Kernel's and `runStructured`'s; this hook only holds the screen state.
 */
export function useGrader(question: Question, language: string, passages?: CodePassage[]) {
  const [ui, setUi] = useState<GradeUi>({ status: "idle" });
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const begin = () => {
    abort.current?.abort();
    abort.current = new AbortController();
    return abort.current;
  };

  const cloudCheck = useRef<((answer: string) => Promise<Grade | null>) | null>(null);

  const grade = useCallback(
    async (answer: string): Promise<Grade | null> => {
      const kernel = trackedKernel();
      if (!kernel) {
        setUi({ status: "unavailable", why: "no-model" });
        return null;
      }
      const controller = begin();
      const planned = kernel.plan(gradeTask(question, answer, { language, passages, signal: controller.signal }));
      setUi({ status: "checking", target: planned.action === "run" ? planned.target : "cloud" });
      try {
        const result = await gradeAnswer(kernel, question, answer, { language, passages, signal: controller.signal, onWait: (wait) => !controller.signal.aborted && isFallback(wait) && setUi((now) => (now.status === "checking" ? { ...now, target: "device", fellBack: true } : now)) });
        if (controller.signal.aborted) return null;
        if (result.status === "stayed") {
          setUi({ status: "idle" }); // only a cloud check can stay; a plain grade never does
          return null;
        }
        if (result.status === "queued") {
          // Written grading never waits in the queue (its result has no screen to come back to), so this is not expected.
          setUi({ status: "unavailable", why: "offline" });
          return null;
        }
        setUi({ status: "graded", grade: result.grade, trace: result.trace, cloud: "idle" });
        // A grade the device was unsure of goes to the cloud by itself only if the person turned that on (and never offline).
        if (result.grade.lowConfidence && autoCloudCheck.get() && kernel.canEscalate(gradeTask(question, answer, { language, passages }), "low-confidence").escalate) {
          void cloudCheck.current?.(answer);
        }
        return { ...result.grade, ranOn: result.trace.target };
      } catch (error) {
        if (controller.signal.aborted) return null;
        if (error instanceof KernelError) setUi({ status: "unavailable", why: whyUnavailable(error) });
        else if (error instanceof StructuredOutputError) setUi({ status: "failed" });
        else setUi({ status: "failed" });
        return null;
      }
    },
    // `question` and `language` identify the screen; a new question gets a new hook instance.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [question.id, language],
  );

  /** Re-grade in the cloud; the new grade replaces the old one. Returns it, or null when it could not be made. */
  const checkInCloud = useCallback(
    async (answer: string): Promise<Grade | null> => {
      const kernel = trackedKernel();
      if (!kernel) return null;
      const controller = begin();
      setUi((now) => (now.status === "graded" ? { ...now, cloud: "checking" } : now));
      try {
        const result = await gradeAnswer(kernel, question, answer, { language, passages, cloud: true, signal: controller.signal });
        if (controller.signal.aborted) return null;
        if (result.status === "queued" || result.status === "stayed") {
          setUi((now) => (now.status === "graded" ? { ...now, cloud: "unavailable" } : now));
          return null;
        }
        setUi({ status: "graded", grade: result.grade, trace: result.trace, cloud: "done" });
        return { ...result.grade, ranOn: result.trace.target };
      } catch (error) {
        if (controller.signal.aborted) return null;
        const next: CloudCheck = error instanceof KernelError ? "unavailable" : "failed";
        setUi((now) => (now.status === "graded" ? { ...now, cloud: next } : now));
        return null;
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [question.id, language],
  );

  cloudCheck.current = checkInCloud;

  const reset = useCallback(() => {
    abort.current?.abort();
    setUi({ status: "idle" });
  }, []);

  return { ui, grade, checkInCloud, reset };
}
