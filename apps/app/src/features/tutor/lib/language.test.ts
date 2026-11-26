import { describe, expect, it } from "vitest";
import { inQuestionsLanguage } from "@/features/snap/lib/flow";
import { buildTurnTask, cannotRunReason, planTurn } from "./turn";

const env = { platform: "web" as const, online: true, device: "ready" as const, deviceSpeed: "fast" as const, policyDeviceOnly: false, cloudBudgetExhausted: false };
const base = { mode: "explain" as const, question: "q", courseTitle: "Maths", sent: [], history: [], weak: [], web: false };
const input = { env, mode: "explain" as const, web: false, question: "why", scopeTokens: 500, passageCount: 6, threadTokens: 0 };

describe("a tutor turn in another language", () => {
  it("carries the non-english need and tells the model the language; English carries neither", () => {
    const hi = buildTurnTask({ ...base, language: "hi" });
    expect(hi.needs).toEqual(["non-english"]);
    expect(hi.system).toContain("Write your whole answer in Hindi");
    for (const language of [undefined, "en", "en-GB"]) {
      const en = buildTurnTask({ ...base, ...(language ? { language } : {}) });
      expect(en.needs).toBeUndefined();
      expect(en.system).not.toContain("Write your whole answer in");
    }
  });

  it("plans the cloud for another language even when the on-device model is ready", () => {
    expect(planTurn(input).target).toBe("device");
    expect(planTurn({ ...input, language: "de" }).target).toBe("cloud");
  });

  it("says offline answers in that language need the cloud, naming the language, not the device model", () => {
    const offline = { ...env, online: false };
    const plan = planTurn({ ...input, env: offline, language: "hi" });
    expect(plan.target).toBeNull();
    expect(cannotRunReason(plan, offline, "hi")).toBe("You are offline, and answers in Hindi need the cloud. Ask again when you are back online.");
    // English offline with the device model ready still runs.
    expect(cannotRunReason(planTurn({ ...input, env: offline }), offline, "en")).toBeNull();
  });
});

describe("Snap and Solve in the question's language", () => {
  const task = { kind: "solve" as const, system: "s", parts: [{ type: "text" as const, text: "Q" }] };
  it("asks for the cloud and for the answer in that language when the question is plainly not English", () => {
    const out = inQuestionsLanguage(task, "2x + 3 = 11 को हल करें। x का मान क्या है और क्यों?");
    expect(out.needs).toEqual(["non-english"]);
    expect(JSON.stringify(out.parts)).toContain("Write the answer in Hindi");
  });
  it("leaves English, formulas and unclear text untouched", () => {
    for (const q of ["Solve 2x + 3 = 11 for x and show the steps in order.", "2x + 3 = 11", ""]) expect(inQuestionsLanguage(task, q)).toBe(task);
  });
});
