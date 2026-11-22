import { describe, expect, it } from "vitest";
import {
  countsAsSkip,
  deviceStepSeenKey,
  goalContinueStep,
  isSkippedAll,
  recordsStudyAnswer,
  shouldSkipDeviceStep,
  showDesktopNotNow,
  startStepLead,
  writtenSubmitAction,
  type QuickCheckResult,
} from "./onboardingLead";

const CLOUD = "From your 4 quick questions. Grading ran in the cloud. This is a starting point, not a score.";
const DEVICE = "From your 4 quick questions. Grading ran on this device. This is a starting point, not a score.";
const LOCAL = "From your 4 quick questions. Multiple choice is checked on this device, with no model call. This is a starting point, not a score.";
const OFFLINE = "Written answers will be checked when you're back online.";

describe("written answers that cannot be graded", () => {
  it("does not treat an ungraded answer as a skip or a stored answer", () => {
    const results: QuickCheckResult[] = ["ungraded", "ungraded", "skip", "correct"];
    const tally = results.reduce(
      (current, result) => ({
        known: current.known + (result === "correct" ? 1 : 0),
        skipped: current.skipped + (countsAsSkip(result) ? 1 : 0),
        ungraded: current.ungraded + (result === "ungraded" ? 1 : 0),
        stored: current.stored + (recordsStudyAnswer(result) ? 1 : 0),
      }),
      { known: 0, skipped: 0, ungraded: 0, stored: 0 },
    );
    expect(countsAsSkip("ungraded")).toBe(false);
    expect(countsAsSkip("skip")).toBe(true);
    expect(recordsStudyAnswer("ungraded")).toBe(false);
    expect(recordsStudyAnswer("skip")).toBe(false);
    expect(recordsStudyAnswer("wrong")).toBe(true);
    expect(recordsStudyAnswer("partial")).toBe(true);
    expect(tally).toEqual({ known: 1, skipped: 1, ungraded: 2, stored: 1 });
    expect(isSkippedAll(results.length, tally.known, tally.skipped, tally.ungraded)).toBe(false);
  });

  it("counts skippedAll only when every question was an explicit skip", () => {
    expect(isSkippedAll(3, 0, 3, 0)).toBe(true);
    expect(isSkippedAll(3, 0, 2, 1)).toBe(false);
    expect(isSkippedAll(3, 0, 0, 3)).toBe(false);
    expect(isSkippedAll(3, 1, 2, 0)).toBe(false);
    expect(isSkippedAll(0, 0, 0, 0)).toBe(false);
  });

  it("ignores an empty written answer and does not record it as a skip", () => {
    expect(writtenSubmitAction({ text: "   ", hasKernel: true, grade: null })).toBe("ignore");
    expect(writtenSubmitAction({ text: "", hasKernel: false, grade: "failed" })).toBe("ignore");
    expect(writtenSubmitAction({ text: "an answer", hasKernel: false, grade: null })).toBe("ungraded");
    expect(writtenSubmitAction({ text: "an answer", hasKernel: true, grade: "failed" })).toBe("ungraded");
    expect(writtenSubmitAction({ text: "an answer", hasKernel: true, grade: null })).toBe("grade");
    expect(writtenSubmitAction({ text: "an answer", hasKernel: true, grade: "done" })).toBe("grade");
  });
});

describe("start-step lead", () => {
  it("keeps the existing sentences exact", () => {
    expect(startStepLead({ count: 0, skippedAll: false, gradedOn: null, ungraded: 0 })).toBe(
      "You have no multiple-choice questions yet, so everything starts at the beginning.",
    );
    expect(startStepLead({ count: 4, skippedAll: true, gradedOn: null, ungraded: 0 })).toBe(
      "You skipped the quick questions, so everything starts at the beginning.",
    );
    expect(startStepLead({ count: 4, skippedAll: false, gradedOn: "cloud", ungraded: 0 })).toBe(CLOUD);
    expect(startStepLead({ count: 4, skippedAll: false, gradedOn: "device", ungraded: 0 })).toBe(DEVICE);
    expect(startStepLead({ count: 4, skippedAll: false, gradedOn: null, ungraded: 0 })).toBe(LOCAL);
  });

  it("uses only the offline sentence when every question was ungraded", () => {
    expect(startStepLead({ count: 4, skippedAll: false, gradedOn: null, ungraded: 4 })).toBe(OFFLINE);
  });

  it("appends the offline sentence when some answers were graded", () => {
    expect(startStepLead({ count: 4, skippedAll: false, gradedOn: "cloud", ungraded: 1 })).toBe(`${CLOUD} ${OFFLINE}`);
    expect(startStepLead({ count: 4, skippedAll: false, gradedOn: "device", ungraded: 1 })).toBe(`${DEVICE} ${OFFLINE}`);
    expect(startStepLead({ count: 4, skippedAll: false, gradedOn: null, ungraded: 1 })).toBe(`${LOCAL} ${OFFLINE}`);
  });
});

describe("goal continue and the device step", () => {
  it("does not leave the goal step until packs are ready", () => {
    expect(goalContinueStep("loading", 0)).toBeNull();
    expect(goalContinueStep("loading", 3)).toBeNull();
    expect(goalContinueStep("error", 0)).toBeNull();
    expect(goalContinueStep("error", 3)).toBeNull();
    expect(goalContinueStep("ready", 3)).toBe("quick-check");
    expect(goalContinueStep("ready", 0)).toBe("start");
  });

  it("skips a ready device step only before this tab has seen it", () => {
    expect(deviceStepSeenKey("ws-1")).toBe("learning-os:device-step-seen:ws-1");
    expect(shouldSkipDeviceStep("ready", false)).toBe(true);
    expect(shouldSkipDeviceStep("ready", true)).toBe(false);
    expect(shouldSkipDeviceStep("checking", false)).toBe(false);
    expect(shouldSkipDeviceStep("downloadable", false)).toBe(false);
  });

  it("offers Not now on desktop views other than checking and not-set-up", () => {
    expect(showDesktopNotNow(false, "ready")).toBe(true);
    expect(showDesktopNotNow(false, "downloading")).toBe(true);
    expect(showDesktopNotNow(false, "paused")).toBe(true);
    expect(showDesktopNotNow(false, "cloud-only")).toBe(true);
    expect(showDesktopNotNow(false, "no-space")).toBe(true);
    expect(showDesktopNotNow(false, "stopped")).toBe(true);
    expect(showDesktopNotNow(false, "checking")).toBe(false);
    expect(showDesktopNotNow(false, "not-set-up")).toBe(false);
    expect(showDesktopNotNow(true, "cloud-only")).toBe(false);
  });
});
