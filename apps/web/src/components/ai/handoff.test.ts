import { describe, expect, it } from "vitest";
import { REBUILD_TASK_KINDS, TASK_PROFILES, type RouteReason } from "@learning-os/kernel";
import { cloudReasonOf } from "@/ai/shareMeter";
import { handoffLong, handoffShort, REASON_LONG, REASON_SHORT } from "./labels";
import { cloudReasonLabel } from "./ShareMeter";
import { policyRows } from "./WhatRunsWhere";

describe("the handoff reason in plain words", () => {
  it("says what a cloud run needed, not just that it needed something", () => {
    expect(handoffShort({ reason: "needs-cloud-capability", needs: ["pdf", "cloud-first"] })).toBe("needed a PDF");
    expect(handoffShort({ reason: "needs-cloud-capability", needs: ["tools.search"] })).toBe("needed a web search");
    expect(handoffLong({ reason: "needs-cloud-capability", needs: ["pdf"] })).toBe("The cloud answered because this task needed a PDF.");
    expect(handoffShort({ reason: "needs-cloud-capability" })).toBe(REASON_SHORT["needs-cloud-capability"]);
  });

  it("words every escalation, in the trace and in the meter", () => {
    for (const reason of ["escalated-invalid-output", "escalated-low-confidence", "escalated-no-first-word"] as RouteReason[]) {
      expect(REASON_SHORT[reason].length).toBeGreaterThan(0);
      expect(REASON_LONG[reason].length).toBeGreaterThan(0);
      expect(cloudReasonOf({ reason, fellBack: true })).toBe(reason);
      expect(cloudReasonLabel(reason)).not.toBe("switched to the cloud");
    }
    expect(handoffLong({ reason: "escalated-low-confidence" })).toMatch(/unsure/);
    expect(cloudReasonLabel("too-large-for-device")).toBe("too long for this device");
  });

  it("splits the meter's cloud reasons by what was needed", () => {
    expect(cloudReasonOf({ reason: "needs-cloud-capability", fellBack: false, needs: ["pdf"] })).toBe("needs-pdf");
    expect(cloudReasonOf({ reason: "needs-cloud-capability", fellBack: false, needs: ["tools.code"] })).toBe("needs-tools");
    expect(cloudReasonOf({ reason: "no-local-model", fellBack: false })).toBe("no-local-model");
    expect(cloudReasonOf({ reason: "local-model-ready", fellBack: true })).toBe("fell-back");
  });
});

describe("What runs where", () => {
  it("is made from the policy table: every visible kind of work appears once, device work first", () => {
    const rows = policyRows();
    const labels = Object.values(TASK_PROFILES).filter((p) => !["warmup", "probe", ...REBUILD_TASK_KINDS].includes(p.kind as never)).map((p) => p.label);
    expect(new Set(rows.map((r) => r.what))).toEqual(new Set(labels));
    expect(rows[0]!.starts).toBe("On this device");
    expect(rows.at(-1)!.starts).toBe("The cloud");
  });

  it("lists when device work moves to the cloud, from each profile's own reasons", () => {
    const grade = policyRows().find((r) => r.what === TASK_PROFILES.grade.label)!;
    expect(grade.moves.join(" ")).toMatch(/unsure/);
    expect(grade.moves.join(" ")).toMatch(/too long/);
    const hint = policyRows().find((r) => r.what === TASK_PROFILES.hint.label)!;
    expect(hint.moves.join(" ")).not.toMatch(/unsure/);
    const quick = policyRows().find((r) => r.what === TASK_PROFILES["pack.quick"].label)!;
    expect(quick.moves).toEqual([]); // never leaves the device
    const tidy = policyRows().find((r) => r.what === TASK_PROFILES.cleanup.label)!;
    expect(tidy.moves.join(" ")).not.toMatch(/input is too long/); // long notes are split on the device
  });
});

describe("What runs where with switches", () => {
  it("shows a switched kind where it now starts, and who switched it", () => {
    const rows = policyRows(TASK_PROFILES, { hint: { start: "cloud", source: "local" }, solve: { start: "device", source: "remote" } });
    const hint = rows.find((r) => r.what === TASK_PROFILES.hint.label)!;
    const solve = rows.find((r) => r.what === TASK_PROFILES.solve.label)!;
    expect(hint).toMatchObject({ starts: "The cloud", switchedBy: "local" });
    expect(solve).toMatchObject({ starts: "On this device", switchedBy: "remote" });
    expect(rows.find((r) => r.what === TASK_PROFILES.grade.label)!.switchedBy).toBeUndefined();
  });
});
