import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { createKernel, KernelError, type GenerateRequest } from "@learning-os/kernel";
import { createFakeAdapter, testEnv } from "@learning-os/kernel/testing";
import { PackSchema } from "@learning-os/schema";
import {
  buildDevicePack,
  DEVICE_PIECE_CHARS,
  DeviceBuildError,
  MAX_DEVICE_PIECES,
  looksNonEnglish,
  routePackBuild,
  splitIntoPieces,
  type DeviceProgress,
  type TierInput,
} from "./device";
import { previousFromPack } from "./ids";
import { loadDevicePrompts } from "./test-utils";

const base: TierInput = { chars: 3_000, hasPdf: false, deviceReady: true, online: true };

describe("which tier builds the pack", () => {
  it.each<[string, Partial<TierInput>, string, string]>([
    ["short notes with a ready model", {}, "device", "fits-on-device"],
    ["notes of a few pieces", { chars: DEVICE_PIECE_CHARS * MAX_DEVICE_PIECES }, "device", "fits-on-device"],
    ["notes too large for a few pieces", { chars: DEVICE_PIECE_CHARS * MAX_DEVICE_PIECES + 1 }, "cloud", "too-large"],
    ["a PDF", { hasPdf: true }, "cloud", "pdf"],
    ["no local model", { deviceReady: false }, "cloud", "no-local-model"],
    ["notes in another language", { nonEnglish: true }, "cloud", "non-english"],
    ["offline with a model", { online: false }, "device", "offline-on-device"],
    ["offline with a model and large notes", { online: false, chars: 90_000 }, "device", "offline-on-device"],
  ])("%s", (_name, over, tier, reason) => {
    expect(routePackBuild({ ...base, ...over })).toMatchObject({ tier, reason });
  });

  it("routes on the real number of pieces, so paragraph waste cannot silently cut the notes", () => {
    expect(routePackBuild({ ...base, chars: 21_000, pieces: 6 })).toMatchObject({ tier: "cloud", reason: "too-large" });
    expect(routePackBuild({ ...base, chars: 21_000, pieces: 4 })).toMatchObject({ tier: "device" });
  });

  it("recognises notes that are mostly not Latin script", () => {
    expect(looksNonEnglish("Osmosis moves water across a membrane, from low to high solute.")).toBe(false);
    expect(looksNonEnglish("Café résumé naïve façade, déjà vu across the Zürich Müller Ångström line.")).toBe(false);
    expect(looksNonEnglish("परासरण में पानी एक झिल्ली के पार जाता है और यह बहुत ज़रूरी है")).toBe(true);
    expect(looksNonEnglish("短い")).toBe(false);
  });

  it("explains the limits of a device build, and truncation when offline with large notes", () => {
    expect(routePackBuild(base).limits.join(" ")).toMatch(/no diagrams/);
    expect(routePackBuild({ ...base, online: false, chars: 90_000 }).limits.join(" ")).toMatch(/only the first/i);
  });

  it("offline without a model or with a PDF cannot build until there is a connection", () => {
    expect(routePackBuild({ ...base, online: false, deviceReady: false })).toMatchObject({ tier: "cloud", waitsForConnection: true });
    expect(routePackBuild({ ...base, online: false, hasPdf: true })).toMatchObject({ tier: "cloud", waitsForConnection: true });
  });

  it("honours an override only when it is possible", () => {
    expect(routePackBuild({ ...base, override: "cloud" })).toMatchObject({ tier: "cloud", reason: "chosen" });
    expect(routePackBuild({ ...base, chars: 90_000, override: "device" })).toMatchObject({ tier: "device", reason: "chosen" });
    expect(routePackBuild({ ...base, hasPdf: true, override: "device" })).toMatchObject({ tier: "cloud", reason: "pdf" });
    expect(routePackBuild({ ...base, online: false, override: "cloud" })).toMatchObject({ tier: "device" });
  });

  it("property: never the device without a ready model, never for a PDF or another language", () => {
    fc.assert(
      fc.property(
        fc.record({
          chars: fc.integer({ min: 0, max: 200_000 }),
          hasPdf: fc.boolean(),
          nonEnglish: fc.boolean(),
          deviceReady: fc.boolean(),
          online: fc.boolean(),
          override: fc.option(fc.constantFrom("device" as const, "cloud" as const), { nil: undefined }),
        }),
        (input) => {
          const decision = routePackBuild(input);
          return decision.tier !== "device" || (input.deviceReady && !input.hasPdf && !input.nonEnglish);
        },
      ),
    );
  });
});

describe("splitting notes into pieces", () => {
  it("keeps short notes as one piece and splits long ones at paragraphs", () => {
    expect(splitIntoPieces("One.\n\nTwo.")).toEqual(["One.\n\nTwo."]);
    const paragraphs = Array.from({ length: 12 }, (_, i) => `Paragraph ${i} ${"word ".repeat(200)}`);
    const pieces = splitIntoPieces(paragraphs.join("\n\n"), 2_500, 10);
    expect(pieces.length).toBeGreaterThan(1);
    expect(pieces.every((p) => p.length <= 2_500)).toBe(true);
  });

  it("property: every piece fits, there are at most maxPieces, and no words are lost or reordered when nothing is cut", () => {
    fc.assert(
      fc.property(fc.array(fc.string({ minLength: 0, maxLength: 400 }), { maxLength: 30 }), fc.integer({ min: 50, max: 600 }), (paras, max) => {
        const input = paras.join("\n\n");
        const pieces = splitIntoPieces(input, max, 3);
        const words = (t: string) => t.split(/\s+/).filter(Boolean);
        const uncut = splitIntoPieces(input, max, Number.POSITIVE_INFINITY);
        return pieces.length <= 3 && uncut.every((p) => p.length <= max) && words(uncut.join(" ")).join(" ") === words(input).join(" ");
      }),
    );
  });
});

// --- building -----------------------------------------------------------------------------------

const prompts = loadDevicePrompts();
const notes = Array.from({ length: 3 }, (_, i) => `Section ${i}. ${"Osmosis moves water across a membrane. ".repeat(40)}`).join("\n\n");
const textOf = (req: GenerateRequest) => req.parts.map((p) => (p.type === "text" ? p.text : "")).join("\n");

interface Quirks {
  badQuestions?: boolean;
  leak?: boolean;
  brokenExplain?: (title: string) => boolean;
}

/** What a small model returns for each device step. Structure only: the tests never look at wording. */
function reply(req: GenerateRequest, quirks: Quirks = {}): string {
  const text = textOf(req);
  if (text.includes('{"concepts"')) {
    const part = /part (\d+)/.exec(text)?.[1] ?? "0";
    return JSON.stringify({ concepts: [{ title: `Idea ${part} A`, summary: "Summary." }, { title: `Idea ${part} B`, summary: "Summary." }] });
  }
  const title = /Concept: (.*)/.exec(text)?.[1] ?? "";
  if (text.includes('{"simple"')) return quirks.brokenExplain?.(title) ? "not json" : JSON.stringify({ simple: `Simple ${title}`, standard: `Standard ${title}` });
  if (text.includes('{"questions"')) {
    return JSON.stringify({
      questions: [
        { type: "mcq", stem: `Which is right about ${title}?`, options: ["Alpha", "Beta", "Gamma"], answer: quirks.badQuestions ? "Delta" : "Beta" },
        { type: "short", stem: `Explain ${title}.`, answer: "Because of the membrane.", rubric: { criteria: [{ description: "Names the membrane", marks: 1 }, { description: "Says water moves", marks: 1 }] } },
      ],
    });
  }
  return JSON.stringify({
    ladders: [
      { question: 1, hints: ["Think about it.", quirks.leak ? "It is beta, the second one" : "Look at the first step."] },
      { question: 2, hints: ["Start with the membrane."] },
    ],
  });
}

function setup(quirks: Quirks = {}, env = {}) {
  const adapter = createFakeAdapter((req) => reply(req, quirks), "device");
  const kernel = createKernel({ adapter, env: () => testEnv(env) });
  return { adapter, kernel };
}
const input = { title: "Osmosis", text: notes, subjectProfile: "school-maths", level: "Grade 8" };

describe("building a pack on the device", () => {
  it("makes a valid pack marked as built on the device, with no diagrams, examples or deep level of its own", async () => {
    const { kernel, adapter } = setup();
    const progress: DeviceProgress[] = [];
    const { pack, flags, runs } = await buildDevicePack(input, { kernel, prompts, onProgress: (p) => progress.push(p) });
    expect(PackSchema.safeParse(pack).success).toBe(true);
    expect(pack.builtOn).toBe("device");
    expect(pack.diagrams).toEqual([]);
    expect(pack.workedExamples).toEqual([]);
    expect(pack.concepts.length).toBeGreaterThan(1);
    for (const concept of pack.concepts) expect(concept.explanations.deep).toBe(concept.explanations.standard);
    expect(pack.questions.some((q) => q.type === "mcq")).toBe(true);
    expect(pack.questions.filter((q) => q.type === "short").every((q) => q.rubric)).toBe(true);
    expect(pack.questions.every((q) => q.hintLadder.length > 0)).toBe(true);
    expect(flags).toEqual([]);
    // Every call stayed on the device: the Kernel was told device-only, so nothing could go to the cloud.
    expect(adapter.calls.length).toBe(runs.length);
    expect(adapter.calls.every((c) => c.mode === "ONLY_ON_DEVICE" && c.modelClass === "device")).toBe(true);
    expect(runs.every((r) => r.trace.target === "device")).toBe(true);
    // Each call is a small single-turn task with a schema, and the notes are only ever data.
    expect(adapter.calls.every((c) => c.schema !== undefined && !c.history?.length)).toBe(true);
    expect(adapter.calls.every((c) => !(c.system ?? "").includes("Osmosis moves water"))).toBe(true);
    // Progress only moves forward and ends complete.
    expect(progress.every((p, i) => i === 0 || p.done >= progress[i - 1]!.done)).toBe(true);
    expect(progress.at(-1)).toMatchObject({ step: "assemble" });
    expect(progress.at(-1)!.done).toBe(progress.at(-1)!.total);
  });

  it("uses only the first pieces of very long notes and says so", async () => {
    const { kernel } = setup();
    const long = Array.from({ length: 40 }, (_, i) => `Paragraph ${i}. ${"water ".repeat(200)}`).join("\n\n");
    const { flags } = await buildDevicePack({ ...input, text: long }, { kernel, prompts });
    expect(flags.map((f) => f.code)).toContain("notes-cut");
  });

  it("gets one repair attempt per step, then skips a concept it still cannot write", async () => {
    const { kernel, adapter } = setup({ brokenExplain: (t) => t.endsWith("A") });
    const { pack, flags } = await buildDevicePack(input, { kernel, prompts });
    expect(flags.filter((f) => f.code === "concept-skipped").length).toBeGreaterThan(0);
    expect(pack.concepts.every((c) => !c.title.endsWith("A"))).toBe(true);
    // A broken explanation is tried twice (the original and the repair).
    expect(adapter.calls.filter((c) => textOf(c).includes('{"simple"') && /Concept: Idea \d A/.test(textOf(c))).length).toBeGreaterThanOrEqual(2);
  });

  it("drops a multiple-choice question whose answer is not an option, and flags it", async () => {
    const { kernel } = setup({ badQuestions: true });
    const { pack, flags } = await buildDevicePack(input, { kernel, prompts });
    expect(pack.questions.some((q) => q.type === "mcq")).toBe(false);
    expect(flags.map((f) => f.code)).toContain("question-dropped");
  });

  it("keeps the pack, concept and question ids when the same notes are built again", async () => {
    const { kernel } = setup();
    const first = await buildDevicePack(input, { kernel, prompts });
    const target = first.pack.concepts[0]!;
    const related = first.pack.questions.find((question) => question.conceptIds.includes(target.id))!;
    const previous = previousFromPack(first.pack);
    previous.packId = "kept-pack";
    previous.concepts = previous.concepts.map((concept) => (concept.id === target.id ? { ...concept, id: "kept-concept" } : concept));
    previous.questions = previous.questions.map((question) => (question.id === related.id ? { ...question, id: "kept-question", conceptIds: ["kept-concept"] } : question));
    const second = await buildDevicePack({ ...input, previous }, { kernel, prompts });
    expect(second.pack.id).toBe("kept-pack");
    expect(second.pack.concepts.find((concept) => concept.title === target.title)?.id).toBe("kept-concept");
    expect(second.pack.questions.find((question) => question.stem === related.stem)?.id).toBe("kept-question");
  });

  it("removes a hint that gives the answer away", async () => {
    const { kernel } = setup({ leak: true });
    const { pack } = await buildDevicePack(input, { kernel, prompts });
    const mcq = pack.questions.find((q) => q.type === "mcq")!;
    expect(mcq.hintLadder.join(" ").toLowerCase()).not.toContain("beta");
  });

  it("fails clearly when nothing can be written", async () => {
    const adapter = createFakeAdapter(() => "not json", "device");
    const kernel = createKernel({ adapter, env: () => testEnv() });
    await expect(buildDevicePack(input, { kernel, prompts })).rejects.toBeInstanceOf(DeviceBuildError);
    await expect(buildDevicePack({ ...input, text: "   " }, { kernel, prompts })).rejects.toMatchObject({ code: "NO_NOTES" });
  });

  it("is refused, and asks the cloud for nothing, when the local model is not ready", async () => {
    const { kernel, adapter } = setup({}, { device: "unavailable" });
    await expect(buildDevicePack(input, { kernel, prompts })).rejects.toBeInstanceOf(KernelError);
    expect(adapter.calls).toHaveLength(0);
  });

  it("stops when the person stops it", async () => {
    const { kernel } = setup();
    const controller = new AbortController();
    controller.abort();
    await expect(buildDevicePack(input, { kernel, prompts, signal: controller.signal })).rejects.toThrow();
  });
});

describe("device output with control characters", () => {
  it("is refused by the schemas, so the repair attempt asks again", async () => {
    const { DeviceExplainSchema, DeviceHintsSchema } = await import("./device");
    expect(DeviceExplainSchema.safeParse({ simple: "Flow is $Q$.", standard: "Flow is $Q = \\frac{\u0005\u0005}{R}$." }).success).toBe(false);
    expect(DeviceHintsSchema.safeParse({ ladders: [{ question: 1, hints: ["\u0005\u0005"] }] }).success).toBe(false);
    expect(DeviceExplainSchema.safeParse({ simple: "Flow is $Q$.\nPressure drives it.", standard: "Flow is $Q$." }).success).toBe(true);
  });
});
