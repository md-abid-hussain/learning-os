import { StructuredOutputError, createKernel, extractJson, runStructured } from "@learning-os/kernel";
import { createFakeAdapter, testEnv } from "@learning-os/kernel/testing";
import { PackSchema, type Question } from "@learning-os/schema";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import sample from "./fixtures/sample-math-8.json";
import { gradeAnswer, gradeSchemaFor, gradeTask, toGrade } from "./grading";

const pack = PackSchema.parse(sample);
const question = pack.questions.find((q) => q.id === "q-one-explain") as Question;
const rubric = question.rubric!;
const schema = gradeSchemaFor(rubric);

type Entry = { id: string; marks: number; reason: string };
const entries: Entry[] = rubric.criteria.map((c) => ({ id: c.id, marks: c.marks, reason: `Reason for ${c.id}.` }));
const body = (criteria: Entry[] = entries) => ({ criteria, feedback: "Say what x is.", confidence: 0.8 });

/** What the grader does with model text: pull the JSON out, then check it against this rubric. */
const parse = (text: string) => {
  const json = extractJson(text, (v) => schema.safeParse(v).success);
  return json === undefined ? undefined : schema.safeParse(json);
};

describe("grade parsing: truncation", () => {
  it("never accepts a proper prefix of a grade, wherever the output was cut", () => {
    const text = JSON.stringify(body());
    fc.assert(fc.property(fc.integer({ min: 0, max: text.length - 1 }), (cut) => {
      expect(parse(text.slice(0, cut))?.success ?? false).toBe(false);
    }), { numRuns: text.length });
    fc.assert(fc.property(fc.integer({ min: 0, max: text.length - 1 }), (cut) => {
      expect(parse("Here is the grade:\n```json\n" + text.slice(0, cut))?.success ?? false).toBe(false);
    }), { numRuns: 100 });
  });
});

describe("grade parsing: prose around the JSON", () => {
  const prose = fc.string({ maxLength: 40 });
  it("reads the same grade whatever text surrounds it, even text with braces and brackets", () => {
    const text = JSON.stringify(body());
    // Text that opens with a brace or bracket and does not parse is read as a cut-off reply, so prose before the JSON does not start with one.
    const noise = fc.oneof(prose.filter((t) => !/^(?:```(?:json)?\s*)?[{[]/.test(t.trim())), fc.constantFrom("Use {name} here. ", "See [1] and {x: 1}. ", "Not { json ", "Sure! ", "Grade ready ]"));
    fc.assert(fc.property(noise, noise, fc.boolean(), (before, after, fenced) => {
      const wrapped = fenced ? `${before}\n\`\`\`json\n${text}\n\`\`\`\n${after}` : `${before} ${text} ${after}`;
      const result = parse(wrapped);
      expect(result?.success).toBe(true);
      if (result?.success) expect(result.data.criteria.map((c) => c.id)).toEqual(rubric.criteria.map((c) => c.id));
    }), { numRuns: 400, examples: [["![", "]", false], ["![", "]", true], ["Grade [", "] done", false]] });
    // 400 parses with schema validation each: quick alone, but it has run past the 5 s default in a loaded full parallel run.
  }, 30_000);
});

describe("grade parsing: a quoted example before the answer", () => {
  it("returns the real grade, the last one that fits the rubric, whatever larger object came before it", () => {
    const real = JSON.stringify(body());
    const decoy = fc.record({ example: fc.array(fc.record({ id: fc.string({ maxLength: 8 }), marks: fc.integer(), note: fc.string({ maxLength: 30 }) }), { minLength: 1, maxLength: 12 }), tip: fc.string({ maxLength: 60 }) });
    const otherGrade = fc.constant(JSON.stringify({ ...body(), criteria: entries.map((e) => ({ ...e, marks: 0 })), confidence: 0.1 }));
    fc.assert(fc.property(fc.oneof(decoy.map((d) => JSON.stringify(d)), otherGrade), fc.string({ maxLength: 20 }).filter((t) => !/[{["`]/.test(t)), (quoted, glue) => {
      const text = `For example: ${quoted}\n${glue} Now the grade:\n${real}`;
      const result = parse(text);
      expect(result?.success).toBe(true);
      if (result?.success) expect(result.data).toEqual(JSON.parse(real));
    }), { numRuns: 400 });
  });

  it("with nothing that fits the rubric, still returns the largest object so the error names what was wrong", () => {
    const text = `Example {"x":1,"y":[1,2,3]} and then {"criteria":[]}`;
    const json = extractJson(text, (v) => schema.safeParse(v).success);
    expect(json).toEqual({ x: 1, y: [1, 2, 3] });
    expect(parse(text)?.success).toBe(false);
  });
});

describe("grade parsing: duplicate and missing ids", () => {
  it("keeps one entry when a criterion is repeated with the same marks, in any order and any case", () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: entries.length - 1 }), fc.boolean(), fc.boolean(), (dup, upper, front) => {
      const copy = { ...entries[dup]!, id: upper ? entries[dup]!.id.toUpperCase() : ` ${entries[dup]!.id} ` };
      const list = front ? [copy, ...entries] : [...entries, copy];
      const result = parse(JSON.stringify(body(list)));
      expect(result?.success).toBe(true);
      if (result?.success) {
        expect(result.data.criteria).toHaveLength(entries.length);
        expect(toGrade(rubric, result.data).earned).toBe(toGrade(rubric, schema.parse(body())).earned);
      }
    }), { numRuns: 200 });
  });

  it("refuses a criterion repeated with different marks: it never picks one", () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: entries.length - 1 }), fc.double({ min: 0, max: 1, noNaN: true }), (dup, other) => {
      fc.pre(other !== entries[dup]!.marks);
      const result = parse(JSON.stringify(body([...entries, { ...entries[dup]!, marks: other }])));
      expect(result?.success).toBe(false);
    }), { numRuns: 200 });
  });

  it("refuses a grade that leaves out any criterion, or adds one the rubric does not have", () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: entries.length - 1 }), (missing) => {
      expect(parse(JSON.stringify(body(entries.filter((_, i) => i !== missing))))?.success).toBe(false);
    }), { numRuns: 20 });
    expect(parse(JSON.stringify(body([...entries, { id: "invented", marks: 1, reason: "x" }])))?.success).toBe(false);
  });
});

describe("grading through the Kernel: a bad answer is retried once, then refused", () => {
  const kernelWith = (replies: string[], source: "device" | "cloud" = "device") => {
    let call = 0;
    const adapter = createFakeAdapter(() => ({ text: replies[Math.min(call++, replies.length - 1)]! }), source);
    return { kernel: createKernel({ adapter, env: () => testEnv(source === "cloud" ? { device: "unavailable" } : {}) }), adapter };
  };
  const good = JSON.stringify(body());

  it("repairs a truncated first answer with a second run", async () => {
    const { kernel } = kernelWith([good.slice(0, 60), good]);
    const result = await gradeAnswer(kernel, question, "Both sides stay balanced; subtracting undoes adding; x = 4.", { language: "en" });
    expect(result.status).toBe("done");
    if (result.status === "done") expect(result.repaired).toBe(true);
  });

  it("repairs duplicate conflicting ids with a second run, and says what was wrong", async () => {
    const conflicting = JSON.stringify(body([...entries, { ...entries[0]!, marks: 0 }]));
    const { kernel } = kernelWith([conflicting, good]);
    const result = await runStructured(kernel, gradeTask(question, "x", { language: "en" }), schema);
    expect(result.status === "done" && result.repaired).toBe(true);
  });

  it("fails with a typed error, never a grade, when the output stays unusable", async () => {
    const { kernel } = kernelWith([good.slice(0, 40), "I cannot grade this.", good.slice(0, 30)]);
    await expect(gradeAnswer(kernel, question, "x", { language: "en", privacy: "device-only" })).rejects.toBeInstanceOf(StructuredOutputError);
  });

  it("gives the cloud a larger output limit than the device, so thinking cannot cut the JSON off", async () => {
    const cloud = kernelWith([good], "cloud");
    await gradeAnswer(cloud.kernel, question, "x", { language: "en" });
    const device = kernelWith([good]);
    await gradeAnswer(device.kernel, question, "x", { language: "en" });
    expect(cloud.adapter.calls[0]!.maxOutputTokens!).toBeGreaterThan(device.adapter.calls[0]!.maxOutputTokens!);
  });
});
