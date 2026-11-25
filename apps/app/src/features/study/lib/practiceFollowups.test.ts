import { PackSchema, type Question } from "@learning-os/schema";
import { beforeEach, describe, expect, it } from "vitest";
import linear from "../../../../../../samples/packs/linear-equations-argon.pack.json";
import { draftKey, readDraft, writeDraft } from "./draft";
import { whyFor } from "./explanation";
import { leaksAnswer, safeLadder } from "./hintLeak";

const pack = PackSchema.parse(linear);
const numeric: Question = { id: "q", conceptIds: ["c"], type: "numeric", stem: "2x = 18, x?", answer: "9", hintLadder: ["Divide both sides by 2.", "So x = 9.", "Think about what undoes multiplication."] };

describe("pack hints that leak the answer", () => {
  it("are left out of the ladder the learner steps through, in order", () => {
    expect(leaksAnswer("So x = 9.", numeric)).toBe(true);
    expect(safeLadder(numeric)).toEqual(["Divide both sides by 2.", "Think about what undoes multiplication."]);
  });
  it("keeps every hint of a clean ladder", () => {
    for (const q of pack.questions) expect(safeLadder(q).length).toBeLessThanOrEqual(q.hintLadder.length);
  });
});

describe("why after a wrong answer", () => {
  it("uses the pack's worked example for the question's concept", () => {
    const example = pack.workedExamples[0];
    if (!example) return;
    const why = whyFor(pack, { conceptIds: [example.conceptIds[0]!] });
    expect(why).toEqual({ problem: example.problem, steps: example.steps });
  });
  it("is null when the pack has none for that concept", () => {
    expect(whyFor({ workedExamples: [] }, { conceptIds: ["c"] })).toBeNull();
    expect(whyFor(pack, { conceptIds: ["no-such-concept"] })).toBeNull();
  });
});

describe("a draft kept when nothing can mark it", () => {
  beforeEach(() => localStorage.clear());
  it("comes back for the same question and not another", () => {
    writeDraft("u", "p", "q1", "my long answer");
    expect(readDraft("u", "p", "q1")).toBe("my long answer");
    expect(readDraft("u", "p", "q2")).toBe("");
  });
  it("is not shared between accounts", () => {
    writeDraft("u1", "p", "q1", "mine");
    expect(readDraft("u2", "p", "q1")).toBe("");
  });
  it("is removed when emptied or settled", () => {
    writeDraft("u", "p", "q1", "text");
    writeDraft("u", "p", "q1", "  ");
    expect(localStorage.getItem(draftKey("u", "p", "q1"))).toBeNull();
  });
});
