import { TUTOR_DEVICE_BUDGET } from "@learning-os/kernel";
import { describe, expect, it } from "vitest";
import { deviceSizedTurn, ranWholeOnDevice } from "./replan";

const passages = Array.from({ length: 32 }, (_, i) => ({ id: `p${i}`, sourceId: "s", ord: i, text: `passage ${i} about subtracting`, tokens: 250 }));
const turn = { mode: "check" as const, question: "Why do we subtract from both sides?", courseTitle: "Maths", weak: [], web: false, summary: "Earlier summary." };
const history = Array.from({ length: 16 }, (_, i) => ({ role: (i % 2 ? "tutor" : "user") as "user" | "tutor", text: `turn ${i}` }));

describe("a device-sized turn after a whole-course fallback", () => {
  it("sends only the device's few passages and two exchanges, pinned to the device", async () => {
    const asked: number[] = [];
    const { task, sent } = await deviceSizedTurn({ turn, history, titles: new Map([["s", "Linear equations"]]), search: async (_q, k) => (asked.push(k), passages) });
    expect(asked).toEqual([TUTOR_DEVICE_BUDGET.passagesMax]);
    expect(sent).toHaveLength(TUTOR_DEVICE_BUDGET.passagesMax);
    expect(task.privacy).toBe("device-only");
    const text = JSON.stringify(task.parts);
    expect(text).toContain("turn 15");
    expect(text).not.toContain("turn 11");
    expect(text).toContain("Earlier summary.");
    expect(text).not.toContain("passage 20 ");
  });
  it("only applies when the whole course was planned for the cloud and the device answered", () => {
    expect(ranWholeOnDevice("whole", "device")).toBe(true);
    expect(ranWholeOnDevice("whole", "cloud")).toBe(false);
    expect(ranWholeOnDevice("retrieve", "device")).toBe(false);
  });
});

describe("which turns retrieve passages", () => {
  it("retrieves for Check my work and web turns even when the plan says whole; the other modes follow the plan", async () => {
    const { retrievesPassages } = await import("./replan");
    expect(retrievesPassages("whole", "check", false)).toBe(true);
    expect(retrievesPassages("whole", "explain", true)).toBe(true);
    expect(retrievesPassages("retrieve", "guide", false)).toBe(true);
    for (const mode of ["guide", "explain", "quiz"]) expect(retrievesPassages("whole", mode, false)).toBe(false);
  });

  it("takes the cloud's passage count for a whole-course plan that retrieves anyway, not one passage (MD-511)", async () => {
    const { retrieveCount } = await import("./replan");
    expect(retrieveCount({ shape: "whole", target: "cloud", passages: 0 })).toBe(12);
    expect(retrieveCount({ shape: "retrieve", target: "device", passages: 4 })).toBe(4);
    expect(retrieveCount({ shape: "retrieve", target: "device", passages: 0 })).toBe(6);
  });
});
