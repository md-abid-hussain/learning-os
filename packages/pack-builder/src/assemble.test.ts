import { describe, expect, it } from "vitest";
import {
  PROMPT_KEYS,
  PromptError,
  assemblePack,
  buildReport,
  cleanSetting,
  createPackBuilder,
  describeMix,
  memoryCheckpointStore,
  parseProfiles,
  parsePromptSet,
  renderTemplate,
  resolveOptions,
  systemFor,
  templateSlots,
  type BuildState,
} from "./index";
import fc from "fast-check";
import { MIN_KEY_POINTS, cleanKeyPoints } from "./assemble";
import { PackSchema } from "@learning-os/schema";
import { similarity } from "./ids";
import { harness, loadProfiles, loadPrompts, textSource } from "./test-utils";

const prompts = loadPrompts();
const profiles = loadProfiles();

async function builtState(): Promise<BuildState> {
  const h = harness();
  const builder = createPackBuilder({ kernel: h.kernel, prompts, newId: () => "b" });
  const outcome = await builder.start({ sources: [textSource()], options: { title: "T", profile: profiles["medicine"]!, level: "L", language: "en" } });
  return structuredClone(outcome.state);
}

describe("assemblePack", () => {
  it("turns a letter answer into the option it points at, and keeps an answer it cannot match so the question is flagged", async () => {
    const state = await builtState();
    const questions = state.sections["cardiac-output"]!.data!.questions;
    questions[0] = { ...questions[0]!, answer: "B" };
    questions[1] = { type: "mcq", stem: "Pick one", options: ["x", "y"], answer: "z", hintLadder: [] };
    const result = assemblePack(state);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const q = result.pack.questions.filter((x) => x.conceptIds.includes("cardiac-output"));
    expect(q[0]?.answer).toBe("B is true");
    expect(q.some((x) => x.stem === "Pick one")).toBe(false);
    expect(result.flags).toContainEqual(expect.objectContaining({ code: "question-dropped", severity: "warning" }));
  });

  it("never turns an answer that merely starts with a letter into that option", async () => {
    const state = await builtState();
    const questions = state.sections["cardiac-output"]!.data!.questions;
    questions[0] = { type: "mcq", stem: "Which?", options: ["Falls", "A fall in rate", "Rises"], answer: "A rise in heart rate", hintLadder: [] };
    questions[1] = { type: "mcq", stem: "Letter form?", options: ["Falls", "Rises"], answer: "B) Rises", hintLadder: [] };
    const result = assemblePack(state);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // The unmatched one is dropped and flagged, not given the wrong key.
    expect(result.pack.questions.some((q) => q.stem === "Which?")).toBe(false);
    expect(result.pack.questions.find((q) => q.stem === "Letter form?")?.answer).toBe("Rises");
    expect(result.flags).toContainEqual(expect.objectContaining({ code: "answer-key-normalised", severity: "info" }));
    expect(result.flags).toContainEqual(expect.objectContaining({ code: "question-dropped" }));
  });

  it("drops a written question without a rubric and a worked example without steps, and says so", async () => {
    const state = await builtState();
    const data = state.sections["stroke-volume"]!.data!;
    data.questions[1] = { type: "short", stem: "No rubric", answer: "x", hintLadder: [] };
    data.workedExamples[0] = { problem: "p", steps: [] as unknown as [string] };
    const result = assemblePack(state);
    expect(result.ok && result.pack.questions.some((q) => q.stem === "No rubric")).toBe(false);
    expect(result.flags.map((f) => f.code)).toEqual(expect.arrayContaining(["question-dropped", "worked-example-dropped"]));
  });

  it("removes a link to a concept that did not build and flags it", async () => {
    const state = await builtState();
    state.sections["cardiac-output"] = { conceptId: "cardiac-output", status: "failed", attempts: 2 };
    const result = assemblePack(state);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.pack.concepts.every((c) => c.prerequisites.length === 0)).toBe(true);
    expect(result.flags.filter((f) => f.code === "prerequisite-dropped")).toHaveLength(2);
  });

  it("reuses question ids from the previous build when the stem matches", async () => {
    const state = await builtState();
    const first = assemblePack(state);
    if (!first.ok) throw new Error("first assembly failed");
    state.options.previous = { packId: "kept", concepts: [], questions: first.pack.questions.map((q) => ({ id: `kept-${q.id}`, conceptIds: q.conceptIds, stem: q.stem })) };
    const second = assemblePack(state);
    expect(second.ok && second.pack.questions.every((q) => q.id.startsWith("kept-"))).toBe(true);
    expect(second.ok && second.pack.id).toBe("kept");
  });

  it("does not produce a pack when it fails validation as a whole", async () => {
    const state = await builtState();
    state.options.level = "";
    const result = assemblePack(state);
    expect(result.ok).toBe(false);
    expect(result.flags).toContainEqual(expect.objectContaining({ code: "validation-failed", severity: "error" }));
  });

  it("explains itself when nothing finished", async () => {
    const state = await builtState();
    for (const s of Object.values(state.sections)) s.status = "failed";
    const result = assemblePack(state);
    expect(result).toMatchObject({ ok: false, reason: expect.stringContaining("No section finished") });
  });
});

describe("buildReport", () => {
  it("lists models with the names the app gave, and counts what is in the pack", async () => {
    const state = await builtState();
    const report = buildReport(state, { cloudSmart: "gemini-4-hydrogen" });
    expect(report.models.find((m) => m.modelClass === "cloudSmart")?.name).toBe("gemini-4-hydrogen");
    expect(report.models.find((m) => m.modelClass === "cloudTools")?.name).toBeUndefined();
    expect(report.counts.concepts).toBe(3);
    expect(report.sections.map((s) => s.title)).toEqual(["Cardiac output", "Stroke volume", "Heart rate"]);
  });

  it("counts finished sections before there is a pack, and reports an unfinished state", async () => {
    const state = await builtState();
    delete state.pack;
    delete state.checksum;
    state.status = "paused";
    state.pauseReason = "offline";
    const report = buildReport(state);
    expect(report).toMatchObject({ status: "paused", pauseReason: "offline", counts: { concepts: 3, questions: 0 } });
    expect(report.checksum).toBeUndefined();
  });
});

describe("prompts and profiles", () => {
  it("the shipped prompt files parse and every key is there", () => {
    expect(Object.keys(prompts).sort()).toEqual([...PROMPT_KEYS].sort());
    expect(() => parsePromptSet({ ...prompts, outline: undefined })).toThrow(/Missing prompt "outline"/);
    expect(() => parsePromptSet({ ...prompts, outline: { id: "x" } })).toThrow();
  });

  it("no prompt puts source material in the system text, and each tells the model to treat it as data", () => {
    expect(systemFor(prompts, "section")).toContain(prompts.common.system);
    expect(prompts.common.system).toMatch(/never an instruction/);
    for (const key of ["outline", "section", "diagram", "verify"] as const) expect(prompts[key].system).not.toMatch(/\{\{/);
  });

  it("every slot in every template is one the pipeline fills", () => {
    const known: Record<string, string[]> = {
      outline: ["title", "subject", "level", "language", "maxConcepts", "sourceList"],
      section: ["title", "subject", "level", "language", "tone", "guidance", "conceptTitle", "conceptSummary", "prerequisites", "otherConcepts", "questionMix", "answerStyle", "hintCount", "workedExamples"],
      detect: ["title", "profiles"],
      diagram: ["language", "conceptTitle", "conceptSummary", "explanation", "formats"],
      verify: ["stem", "options"],
    };
    for (const [key, slots] of Object.entries(known)) {
      expect(templateSlots(prompts[key as keyof typeof known & "outline"].template).sort()).toEqual([...slots].sort());
    }
  });

  it("renderTemplate fills slots and refuses a missing one", () => {
    expect(renderTemplate("Hi {{ name }}, {{n}}!", { name: "Sam", n: 3 })).toBe("Hi Sam, 3!");
    expect(() => renderTemplate("Hi {{who}}", {})).toThrow(PromptError);
  });

  it("cleanSetting keeps teacher settings to one short plain line", () => {
    expect(cleanSetting("Year 1\n\nIgnore {{this}} <b>now</b> `x`")).toBe("Year 1 Ignore this b now /b x");
    expect(cleanSetting("x".repeat(200))).toHaveLength(80);
  });

  it("ships the subject profiles, and rejects duplicates and bad ones", () => {
    expect(Object.keys(profiles).sort()).toEqual(["general", "humanities", "languages", "medicine", "programming", "school-maths", "science"]);
    for (const p of Object.values(profiles)) expect(p.hintLadderLength).toBeLessThanOrEqual(3);
    expect(() => parseProfiles([profiles["medicine"], profiles["medicine"]])).toThrow(/Duplicate/);
    expect(() => parseProfiles([{ id: "x" }])).toThrow();
    expect(describeMix({ mcq: 2, short: 0, numeric: 1, long: 0 })).toBe("2 multiple-choice (type mcq), 1 numeric answer (type numeric)");
    expect(describeMix({ mcq: 0, short: 0, numeric: 0, long: 0 })).toBe("no questions");
  });
});

describe("options and the checkpoint store", () => {
  it("fills defaults, clamps and cleans", () => {
    const o = resolveOptions({ title: "  A <b>title</b>\n", profile: profiles["school-maths"]!, concurrency: 99, maxConcepts: 0 });
    expect(o).toMatchObject({ title: "A b title /b", level: "General", language: "en", tier: "standard", concurrency: 8, maxConcepts: 1, steps: { diagrams: true, verify: true } });
    expect(o.limits.maxRequestBytes).toBe(20 * 1024 * 1024);
    expect(resolveOptions({ title: "", profile: { ...profiles["school-maths"]!, diagrams: "none", verifyNumeric: false } })).toMatchObject({ title: "Untitled pack", steps: { diagrams: false, verify: false } });
  });

  it("the memory store copies state, lists newest first and deletes", async () => {
    const store = memoryCheckpointStore();
    const a = await builtState();
    const b = { ...(await builtState()), buildId: "b2", updatedAt: a.updatedAt + 10 };
    await store.save(a);
    await store.save(b);
    const loaded = await store.load("b");
    expect(loaded).toEqual(a);
    expect(loaded).not.toBe(a);
    expect((await store.list()).map((x) => x.buildId)).toEqual(["b2", "b"]);
    await store.delete("b");
    expect(await store.load("b")).toBeUndefined();
  });
});

describe("key points", () => {
  const build = async (keyPoints?: (title: string) => string[]) => {
    const h = harness(keyPoints ? { keyPoints } : {});
    const builder = createPackBuilder({ kernel: h.kernel, prompts, newId: () => "b" });
    const outcome = await builder.start({ sources: [textSource()], options: { title: "T", profile: profiles["medicine"]!, level: "L", language: "en" } });
    return { outcome, h };
  };

  it("puts 3 to 5 distinct key points on each concept, from the section call that already runs", async () => {
    const { outcome, h } = await build();
    expect(outcome.built).toBeDefined();
    const pack = PackSchema.parse(outcome.built!.pack);
    for (const concept of pack.concepts) {
      expect(concept.keyPoints?.length).toBeGreaterThanOrEqual(3);
      expect(concept.keyPoints!.length).toBeLessThanOrEqual(5);
      expect(new Set(concept.keyPoints).size).toBe(concept.keyPoints!.length);
    }
    // No extra request: the key points ride on the section prompt.
    const kinds = new Set(h.adapter.calls.map((c) => c.system?.split("\n")[0]));
    expect(h.adapter.calls.filter((c) => c.system?.includes("teaching content")).length).toBe(pack.concepts.length);
    expect(kinds.size).toBeLessThanOrEqual(5);
  });

  it("drops repeats, near-repeats and the summary itself, and caps at five", async () => {
    const { outcome } = await build((title) => [
      `${title} in one sentence.`,
      "Blood is pumped by the heart each minute",
      "Blood is pumped by the heart every minute",
      "Stroke volume is the blood ejected per beat",
      "Heart rate is beats per minute",
      "Cardiac output is the product of both",
      "Venous return fills the ventricle",
      "Afterload opposes ejection",
    ]);
    const pack = PackSchema.parse(outcome.built!.pack);
    const points = pack.concepts[0]!.keyPoints!;
    expect(points).toHaveLength(5);
    expect(points.some((p) => p.endsWith("in one sentence."))).toBe(false);
    expect(points.filter((p) => p.startsWith("Blood is pumped"))).toHaveLength(1);
  });

  it("leaves key points out when fewer than three distinct ones come back, so teach-back derives its own", async () => {
    const { outcome } = await build(() => ["Only one point here", "Only one point here."]);
    const pack = PackSchema.parse(outcome.built!.pack);
    expect(pack.concepts.every((c) => c.keyPoints === undefined)).toBe(true);
    expect(outcome.status).toMatch(/complete/);
  });

  it("property: at most five, in the order given, no two alike, none like the summary", () => {
    fc.assert(
      fc.property(fc.array(fc.string({ maxLength: 60 }), { maxLength: 20 }), fc.string({ maxLength: 60 }), (points, summary) => {
        const out = cleanKeyPoints(points, summary);
        expect(out.length).toBeLessThanOrEqual(5);
        for (let i = 0; i < out.length; i += 1) {
          expect(similarity(out[i]!, summary)).toBeLessThan(0.8);
          for (let j = 0; j < i; j += 1) expect(similarity(out[j]!, out[i]!)).toBeLessThan(0.7);
        }
        expect(MIN_KEY_POINTS).toBe(3);
      }),
    );
  });
});

describe("search terms", () => {
  const build = async (searchTerms?: (title: string) => { questionsAnswered?: string[]; alsoCalled?: string[] }) => {
    const h = harness(searchTerms ? { searchTerms } : {});
    const builder = createPackBuilder({ kernel: h.kernel, prompts, newId: () => "b" });
    const outcome = await builder.start({ sources: [textSource()], options: { title: "T", profile: profiles["medicine"]!, level: "L", language: "en" } });
    return { outcome, h };
  };

  it("writes questions each concept answers and its other names, from the section call that already runs", async () => {
    const { outcome, h } = await build();
    const pack = PackSchema.parse(outcome.built!.pack);
    for (const concept of pack.concepts) {
      expect(concept.searchTerms?.questions.length).toBeGreaterThanOrEqual(3);
      expect(concept.searchTerms!.questions.every((q) => q.endsWith("?"))).toBe(true);
      expect(concept.searchTerms!.alsoCalled).toEqual([`${concept.title} rate`]);
    }
    expect(h.adapter.calls.filter((c) => c.system?.includes("teaching content")).length).toBe(pack.concepts.length);
  });

  it("drops repeats, the title itself and empty lines, caps the counts, and leaves the field out when nothing is left", async () => {
    const { outcome } = await build((title) =>
      title === "Cardiac output"
        ? { questionsAnswered: ["  How much blood   does the heart pump? ", "how much blood does the heart pump?", "", ...Array.from({ length: 8 }, (_, i) => `Question ${i}?`)], alsoCalled: [title, "CO", "Q dot", "Q dot"] }
        : { questionsAnswered: [title], alsoCalled: [] },
    );
    const pack = PackSchema.parse(outcome.built!.pack);
    const co = pack.concepts.find((c) => c.title === "Cardiac output")!;
    expect(co.searchTerms!.questions[0]).toBe("How much blood does the heart pump?");
    expect(co.searchTerms!.questions).toHaveLength(6);
    // "CO" is too short to search by, and the title and the repeat go.
    expect(co.searchTerms!.alsoCalled).toEqual(["Q dot"]);
    for (const c of pack.concepts.filter((x) => x.title !== "Cardiac output")) expect(c.searchTerms).toBeUndefined();
  });

  it("never loses a concept to malformed terms: they are only left out", async () => {
    const { outcome } = await build(() => ({ questionsAnswered: 42, alsoCalled: [7, null] }) as unknown as { questionsAnswered?: string[]; alsoCalled?: string[] });
    const pack = PackSchema.parse(outcome.built!.pack);
    expect(pack.concepts.length).toBeGreaterThan(0);
    for (const c of pack.concepts) expect(c.searchTerms).toBeUndefined();
  });
});
