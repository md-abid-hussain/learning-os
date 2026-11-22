import type { DeviceView } from "@/ai/deviceView";
import type { DeviceStatus } from "@/ai/runtime";

/** One quick-check answer. "ungraded" is a written answer that could not be graded, and is not a skip. */
export type QuickCheckResult = "correct" | "wrong" | "partial" | "skip" | "ungraded";

export type PacksStatus = "loading" | "ready" | "error";

const WRITTEN_OFFLINE = "Written answers will be checked when you're back online.";

/** Empty text is ignored. No kernel, a grade that did not finish, or a thrown grade is ungraded, never a skip. */
export function writtenSubmitAction(input: { text: string; hasKernel: boolean; grade: null | "done" | "failed" }): "ignore" | "ungraded" | "grade" {
  if (!input.text.trim()) return "ignore";
  if (!input.hasKernel || input.grade === "failed") return "ungraded";
  return "grade";
}

/** An explicit "I don't know yet". An ungraded written answer does not count. */
export function countsAsSkip(result: QuickCheckResult): boolean {
  return result === "skip";
}

/** Answers that become a study event. Skips and ungraded written answers do not. */
export function recordsStudyAnswer(result: QuickCheckResult): boolean {
  return result === "correct" || result === "partial" || result === "wrong";
}

/** True only when every question was an explicit skip. */
export function isSkippedAll(count: number, known: number, skipped: number, ungraded: number): boolean {
  return count > 0 && skipped === count && known === 0 && ungraded === 0;
}

/** Where Goal's Continue goes. Packs that are still opening, or that failed to open, do not continue. */
export function goalContinueStep(status: PacksStatus, questionCount: number): "quick-check" | "start" | null {
  if (status !== "ready") return null;
  return questionCount > 0 ? "quick-check" : "start";
}

export function deviceStepSeenKey(workspaceId: string): string {
  return `learning-os:device-step-seen:${workspaceId}`;
}

/** Skip the device step once per tab when the on-device model is already ready. */
export function shouldSkipDeviceStep(device: DeviceStatus, seen: boolean): boolean {
  return device === "ready" && !seen;
}

/** Desktop device cards other than checking and not-set-up need their own Not now. The phone keeps Continue. */
export function showDesktopNotNow(isPhone: boolean, view: DeviceView): boolean {
  return !isPhone && view !== "not-set-up" && view !== "checking";
}

/** The start-step lead. Existing sentences stay exact; ungraded written answers add one sentence. */
export function startStepLead(input: { count: number; skippedAll: boolean; gradedOn: "device" | "cloud" | null; ungraded: number }): string {
  const { count, skippedAll, gradedOn, ungraded } = input;
  if (count > 0 && ungraded === count) return WRITTEN_OFFLINE;
  const base =
    count === 0
      ? "You have no multiple-choice questions yet, so everything starts at the beginning."
      : skippedAll
        ? "You skipped the quick questions, so everything starts at the beginning."
        : gradedOn === "cloud"
          ? `From your ${count} quick questions. Grading ran in the cloud. This is a starting point, not a score.`
          : gradedOn === "device"
            ? `From your ${count} quick questions. Grading ran on this device. This is a starting point, not a score.`
            : `From your ${count} quick questions. Multiple choice is checked on this device, with no model call. This is a starting point, not a score.`;
  if (ungraded > 0) return `${base} ${WRITTEN_OFFLINE}`;
  return base;
}
