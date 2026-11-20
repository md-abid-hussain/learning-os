// @vitest-environment jsdom
import { PackSchema } from "@learning-os/schema";
import { describe, expect, it } from "vitest";
import { sanitizeSvg } from "@/lib/sanitizeSvg";
import sample from "./samples/sample-math-8.json";

const pack = PackSchema.parse(sample);

describe("the sample pack", () => {
  it("is a valid pack with the shape the brief asks for", () => {
    expect(pack.concepts).toHaveLength(5);
    expect(pack.concepts.filter((c) => c.prerequisites.length > 0).length).toBeGreaterThanOrEqual(3);
    expect(pack.questions.length).toBeGreaterThanOrEqual(12);
    expect(new Set(pack.questions.map((q) => q.type))).toEqual(new Set(["mcq", "numeric", "short", "long"]));
    expect(pack.questions.filter((q) => q.type === "long")).toHaveLength(1);
    expect(pack.workedExamples).toHaveLength(2);
    expect(pack.diagrams.filter((d) => d.format === "svg")).toHaveLength(1);
  });

  it("covers every concept with at least two questions, and every question has a full hint ladder", () => {
    for (const concept of pack.concepts) {
      expect(pack.questions.filter((q) => q.conceptIds.includes(concept.id)).length).toBeGreaterThanOrEqual(2);
    }
    for (const question of pack.questions) expect(question.hintLadder).toHaveLength(3);
  });

  it("has three explanation levels per concept, and they differ", () => {
    for (const concept of pack.concepts) {
      const { simple, standard, deep } = concept.explanations;
      expect(new Set([simple, standard, deep]).size).toBe(3);
      expect(deep.length).toBeGreaterThan(simple.length);
    }
  });

  it("is plain Markdown with no HTML, as prompts/pack-builder/common.json requires", () => {
    const text: string[] = [];
    for (const c of pack.concepts) text.push(c.title, c.summary, ...Object.values(c.explanations));
    for (const q of pack.questions) {
      text.push(q.stem, q.answer, ...(q.options ?? []), ...q.hintLadder, ...(q.rubric?.criteria.map((r) => r.description) ?? []));
    }
    for (const w of pack.workedExamples) text.push(w.problem, ...w.steps);
    for (const d of pack.diagrams) text.push(d.alt);
    for (const t of text) {
      expect(t).not.toMatch(/<\/?[a-z][^>]*>/i);
      // Dollar signs come in pairs, so every formula is closed.
      expect((t.match(/\$/g) ?? []).length % 2).toBe(0);
    }
  });

  it("gives no hint that contains the final answer of a numeric or multiple-choice question", () => {
    for (const q of pack.questions.filter((x) => x.type === "numeric")) {
      const answer = q.answer.replace(/[^\w.-]/g, "");
      const standalone = new RegExp(`(?<![\\w.])${answer.replace(".", "\\.")}(?![\\w.])`);
      for (const hint of q.hintLadder) expect(hint, `${q.id}: ${hint}`).not.toMatch(standalone);
    }
    for (const q of pack.questions.filter((x) => x.type === "mcq")) {
      for (const hint of q.hintLadder) expect(hint.replace(/\s+/g, "")).not.toContain(q.answer.replace(/\s+/g, ""));
    }
  });

  it("has a diagram that is still a drawing after sanitising, with alt text", () => {
    const [diagram] = pack.diagrams;
    expect(diagram!.alt.length).toBeGreaterThan(20);
    const clean = sanitizeSvg(diagram!.content);
    expect(clean).toContain("<svg");
    expect(clean).toContain("<rect");
    expect(clean).toContain("<text");
    // The labels survive: the box with x, the 3, the 7 and the caption.
    expect(clean).toMatch(/>x<\/text>/);
    expect(clean).toContain("x + 3 = 7: both pans weigh the same");
  });
});
