import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createKernel, type Kernel } from "@learning-os/kernel";
import { createFakeAdapter, testEnv, type FakeAdapter, type FakeReply } from "@learning-os/kernel/testing";
import type { Env, GenerateRequest } from "@learning-os/kernel";
import { parseProfiles, type SubjectProfile } from "./profiles";
import { parsePromptSet, type PromptSet } from "./prompts";
import { parseDevicePrompts, type DevicePromptSet } from "./device";
import type { SourceInput } from "./types";

const root = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url));
const json = (path: string): unknown => JSON.parse(readFileSync(root(path), "utf8"));

/** The real prompt files from the repo, so tests also prove they parse and that every slot is filled. */
export function loadPrompts(): PromptSet {
  return parsePromptSet({
    common: json("prompts/pack-builder/common.json"),
    outline: json("prompts/pack-builder/outline.json"),
    section: json("prompts/pack-builder/section.json"),
    diagram: json("prompts/pack-builder/diagram.json"),
    verify: json("prompts/pack-builder/verify.json"),
    detect: json("prompts/pack-builder/detect.json"),
  });
}

export function loadDevicePrompts(): DevicePromptSet {
  return parseDevicePrompts(Object.fromEntries(["common", "outline", "explain", "questions", "hints"].map((key) => [key, json(`prompts/pack-builder/device/${key}.json`)])));
}

export function loadProfiles(): Record<string, SubjectProfile> {
  return parseProfiles(readdirSync(root("prompts/profiles")).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).sort().map((id) => json(`prompts/profiles/${id}.json`)));
}

export const GOOD_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 60"><rect x="5" y="5" width="40" height="20" fill="none" stroke="currentColor"/><text x="10" y="20" font-size="12">CO</text></svg>';

export const TITLES = ["Cardiac output", "Stroke volume", "Heart rate"];

export interface FixtureOptions {
  titles?: string[];
  /** Concept title to its prerequisite titles. */
  prerequisites?: Record<string, string[]>;
  /** Return garbage for this section on this 1-based request number. */
  breakSection?: (title: string, request: number) => boolean;
  /** What the diagram request returns for a concept. */
  diagram?: (title: string, request: number) => unknown;
  /** The value the verify step "computes" for a stem. */
  computed?: (stem: string) => number | string;
  /** Code runs reported with a verify answer. */
  codeRuns?: number;
  numericAnswer?: string;
  /** The key points the section request returns for a concept. */
  keyPoints?: (title: string) => string[];
  /** The search terms the section request returns for a concept (questions it answers, other names). */
  searchTerms?: (title: string) => { questionsAnswered?: string[]; alsoCalled?: string[] };
  /** An error to throw for any request, by request number across the build. */
  fail?: (request: number, req: GenerateRequest) => Error | undefined;
  /** The visual plan the outline returns for a concept (default: a diagram for each, as before the plan existed). */
  visual?: (title: string) => { visual: string; visualReason?: string; imageQuery?: string } | undefined;
  /** Hold every request until released; returns the in-flight peak. */
  gate?: () => Promise<void>;
}

/** A value the pipeline sent as a delimited DATA block. */
const dataValue = (text: string, name: string) => new RegExp(String.raw`<<<DATA name="${name}" boundary="([^"]+)">>>\n([\s\S]*?)\n<<<END DATA \1>>>`).exec(text)?.[2]?.trim() ?? "";
const textOf = (req: GenerateRequest) => req.parts.map((p) => (p.type === "text" ? p.text : "")).join("\n");

/** What a model returns for the Pack Builder's prompts. Structure only: the tests never look at wording. */
export function fixtureReply(options: FixtureOptions = {}) {
  const titles = options.titles ?? TITLES;
  const seen = new Map<string, number>();
  const bump = (key: string) => {
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    return n;
  };
  let request = 0;
  let inFlight = 0;
  const stats = { peak: 0 };

  const reply = async (req: GenerateRequest): Promise<FakeReply> => {
    request += 1;
    const failure = options.fail?.(request, req);
    if (failure) return failure;
    inFlight += 1;
    stats.peak = Math.max(stats.peak, inFlight);
    try {
      await options.gate?.();
      const system = req.system ?? "";
      const text = textOf(req);
      if (system.includes("list the concepts")) {
        const marker = /<<<SOURCE id="([^"]+)" unit="[^"]+" part="([^"]*)"/.exec(text);
        const page = marker?.[2] ? Number(/page (\d+)/.exec(marker[2])?.[1]) || undefined : undefined;
        return JSON.stringify({
          concepts: titles.map((title) => ({
            title,
            summary: `${title} in one sentence.`,
            prerequisites: options.prerequisites?.[title] ?? (title === titles[0] ? [] : [titles[0]]),
            sourceRefs: marker ? [{ sourceId: marker[1], ...(page ? { page } : {}) }] : [],
            ...(options.visual ? options.visual(title) : { visual: "diagram", visualReason: "A picture of it helps." }),
          })),
        });
      }
      if (system.includes("teaching content for one concept")) {
        const title = dataValue(text, "conceptTitle");
        const n = bump(`section:${title}`);
        if (options.breakSection?.(title, n)) return "this is not json";
        return JSON.stringify({
          explanations: { simple: `${title}, simply.`, standard: `${title}, at level.`, deep: `${title}, in depth.` },
          questions: [
            { type: "mcq", stem: `Which statement about ${title} is true?`, options: ["A is true", "B is true", "C is true"], answer: "B is true", hintLadder: ["Think about the definition.", "Rule out one option."] },
            { type: "short", stem: `Define ${title}.`, answer: "A definition.", hintLadder: ["Start from the units."], rubric: { criteria: [{ description: "States the definition", marks: 2 }] } },
            { type: "numeric", stem: `Compute the ${title} for 4 and 3.`, answer: options.numericAnswer ?? "12", hintLadder: ["Multiply."] },
          ],
          workedExamples: [{ problem: `Work out ${title} for 2 and 5.`, steps: ["Multiply 2 by 5.", "The result is 10."] }],
          keyPoints: options.keyPoints ? options.keyPoints(title) : [`What ${title} means`, `How ${title} is measured`, `Why ${title} matters in practice`],
          ...(options.searchTerms ? options.searchTerms(title) : { questionsAnswered: [`What is ${title} for?`, `How do I work out ${title}?`, `Why does ${title} change?`], alsoCalled: [`${title} rate`] }),
        });
      }
      if (system.includes("draw one diagram")) {
        const title = dataValue(text, "conceptTitle");
        const n = bump(`diagram:${title}`);
        // Without an override, draw in whichever format the profile allows.
        const mermaidOnly = /Allowed formats: mermaid\./.test(text);
        const fallback = mermaidOnly
          ? { diagram: { format: "mermaid", content: "flowchart TD\n  A[Start] --> B[End]", alt: `A flow for ${title}.` } }
          : { diagram: { format: "svg", content: GOOD_SVG, alt: `A diagram of ${title}.` } };
        return JSON.stringify(options.diagram ? options.diagram(title, n) : fallback);
      }
      if (system.includes("solve one numeric question")) {
        const stem = dataValue(text, "stem");
        const value = options.computed ? options.computed(stem) : 12;
        const runs = options.codeRuns ?? 1;
        return {
          text: JSON.stringify({ value, unit: "units" }),
          codeExecutions: Array.from({ length: runs }, () => ({ code: "print(4*3)", output: typeof value === "number" ? String(value) : "12", outcome: "ok" as const })),
        };
      }
      return new Error("The fixture model got a prompt it does not know.");
    } finally {
      inFlight -= 1;
    }
  };
  return { reply, stats, requests: () => request };
}

export interface Harness {
  adapter: FakeAdapter;
  kernel: Kernel;
  env: { current: Env };
  stats: { peak: number };
}

export function harness(options: FixtureOptions = {}, env: Partial<Env> = {}): Harness {
  const { reply, stats } = fixtureReply(options);
  const adapter = createFakeAdapter((req) => reply(req));
  const state = { current: testEnv(env) };
  const kernel = createKernel({
    adapter,
    env: () => state.current,
    limits: { buckets: false, retry: { baseMs: 1, capMs: 1, maxAttempts: 2 } },
    sleep: async () => {},
    random: () => 0,
  });
  return { adapter, kernel, env: state, stats };
}

export const textSource = (text = "The heart pumps blood. Cardiac output is stroke volume times heart rate.", id = "notes"): SourceInput => ({ kind: "text", id, title: "Lecture notes", text });
