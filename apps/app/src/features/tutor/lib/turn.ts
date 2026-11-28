import { planContext, TUTOR_DEVICE_BUDGET, type ContextPlan, type Env, type Task, type TutorMode } from "@learning-os/kernel";
import { findCycle, VisualEnvelopeSchema, CardsBlockSchema, CodeBlockSchema, FlowBlockSchema, GeometryBlockSchema, MermaidBlockSchema, PlotBlockSchema, SIM_SPECS, SimBlockSchema, QuizBlockSchema, StepsBlockSchema, TableBlockSchema, ChartBlockSchema, type Passage } from "@learning-os/schema";
import { z } from "zod";
import { lightSchema } from "@/features/course/lib/syllabus";
import { isEnglish } from "@/kernel/tutor/tutorTasks";
import { languageName } from "@/lib/language";
import { GENERAL_RULE } from "@/agent/general";
import type { Sent } from "@/features/library/lib/ask";
import { COURSE_CARD_CHARS } from "./material";

export const MODE_INFO: Record<TutorMode, { label: string; hint: string; instruction: string }> = {
  explain: {
    label: "Answer",
    hint: "A direct answer with an example",
    instruction:
      "Answer directly: start with the answer or the main idea in one or two sentences, then explain it, then give one concrete example. " +
      "If the learner asks to be taught a topic ('teach me X', 'from basics'), give a short plan of 3 to 5 steps and then teach the first step right away. Never reply with only a question.",
  },
  guide: {
    label: "Guide me",
    hint: "Asks you questions and gives one hint at a time",
    instruction:
      "You are a Socratic tutor. Do NOT give the final answer first. Ask ONE short question that moves the learner a step forward, or give ONE small hint. " +
      "Give the answer only if the learner has tried, or asks you to show it. Keep it to three sentences.",
  },
  quiz: {
    label: "Quiz me",
    hint: "Questions on what you find hard",
    instruction:
      "You are quizzing the learner. Ask ONE question at a time about the topic (or about the weak concepts listed), then stop. " +
      "When the learner answers, mark it against the passages in one or two sentences, then ask the next question.",
  },
  check: {
    label: "Check my work",
    hint: "Marks your working step by step",
    instruction:
      "The learner gives you their working. Mark it step by step against the passages: say what is right, and point at the FIRST wrong step. " +
      "Quote their steps exactly as they wrote them; never restate a step they did not write. " +
      "Do not rewrite the whole solution. Ask them to try that step again.",
  },
};

const BASE = `You are the tutor for one student's course inside Learning OS. Use the PASSAGES as your source of truth.
Cite what you take from a passage like [P2] right after the claim. Never cite a label that is not listed. Never invent facts or sources.
Questions about the course itself (what it covers, its units and concepts, what comes next) are answered from the COURSE OUTLINE.
${GENERAL_RULE}
Write plain sentences, short paragraphs, no headings.`;

export interface TurnInput {
  mode: TutorMode;
  question: string;
  courseTitle: string | null;
  /** The course's title, units and concepts (see `courseOutline`), sized for where the turn runs. */
  outline?: string;
  sent: readonly Sent[];
  /** Earlier turns, oldest first. A device turn carries the last two exchanges, a cloud turn up to eight. */
  history: readonly { role: "user" | "tutor"; text: string }[];
  /** Titles of concepts the learner model says are weak, for Quiz me. */
  weak: readonly string[];
  web: boolean;
  /** The rolling summary of what came before `history`, when the thread has one. */
  summary?: string;
  /** The language to answer in (a base code). Absent or English: nothing changes. Another language needs the cloud. */
  language?: string;
  /** "device": every part is cut to what the planner counted for it, so the prompt stays within the device budget (MD-511). */
  sizing?: "device";
}

/** What a device turn may carry of each part, in characters (about 4 a token), from the planner's budget. */
export const DEVICE_CHARS = {
  passage: TUTOR_DEVICE_BUDGET.passage * 4,
  history: TUTOR_DEVICE_BUDGET.recentMax * 4,
  summary: TUTOR_DEVICE_BUDGET.summaryMax * 4,
  card: COURSE_CARD_CHARS,
} as const;

/** The newest messages that fit in `max` characters, oldest first; the oldest that half fits is cut. */
function recentWithin(history: readonly { role: "user" | "tutor"; text: string }[], max: number): string[] {
  const lines: string[] = [];
  let used = 0;
  for (const h of [...history].reverse()) {
    const line = `${h.role === "user" ? "Student" : "Tutor"}: ${h.text.slice(0, 1200)}`;
    if (used + line.length + 1 > max) {
      const room = max - used - 1;
      if (room > 80) lines.unshift(`${line.slice(0, room - 1)}…`);
      break;
    }
    lines.unshift(line);
    used += line.length + 1;
  }
  return lines;
}

export function buildTurnTask(input: TurnInput): Task {
  const device = input.sizing === "device";
  // A pack passage runs to about 1,000 tokens; the device planner counts 250 for each, so each is cut to that.
  const textOf = (s: Sent) => (device && s.passage.text.length > DEVICE_CHARS.passage ? `${s.passage.text.slice(0, DEVICE_CHARS.passage - 1)}…` : s.passage.text);
  const passages = input.sent.map((s) => `[${s.label}] (${s.source.title})\n${textOf(s)}`).join("\n\n");
  const history = (device ? recentWithin(input.history, DEVICE_CHARS.history) : input.history.map((h) => `${h.role === "user" ? "Student" : "Tutor"}: ${h.text.slice(0, 1200)}`)).join("\n");
  const outline = input.outline ? input.outline.slice(0, DEVICE_CHARS.card) : "";
  const summary = input.summary ? input.summary.slice(0, device ? DEVICE_CHARS.summary : 1200) : "";
  const tokens = input.sent.reduce((n, s) => n + Math.ceil(textOf(s).length / 4), 0);
  const weak = input.mode === "quiz" && input.weak.length > 0 ? `\nConcepts this student finds hard (quiz these first): ${input.weak.slice(0, 5).join("; ")}.` : "";
  return {
    kind: "tutor.turn",
    mode: input.mode,
    urgency: "interactive",
    // A turn that cannot run is refused at once with a plain message (see `cannotRunReason`), never held in the queue.
    queueIfOffline: false,
    // On-device answers are in English: another language goes to the cloud (the Kernel's `non-english` need).
    ...(input.language && !isEnglish(input.language) ? { needs: ["non-english" as const] } : {}),
    ...(input.web ? { searchGrounding: true } : {}),
    system: `${BASE}${input.language && !isEnglish(input.language) ? `\nWrite your whole answer in ${languageName(input.language)}, the language of the course.` : ""}\n${MODE_INFO[input.mode].instruction}${input.web ? "\nThe web switch is on: you may use Google Search, and say when a claim comes from the web." : ""}\nCourse: ${input.courseTitle ?? "everything the student has added"}.${weak}`,
    scope: { tokens, kind: input.sent.length > 24 ? "whole" : "passages" },
    scopeTrace: { passageIds: input.sent.map((s) => s.passage.id), sourceIds: [...new Set(input.sent.map((s) => s.source.id))], tokens, kind: input.sent.length > 24 ? "whole" : "passages" },
    parts: [{ type: "text", text: `${outline ? `COURSE OUTLINE\n${outline}\n\n` : ""}PASSAGES\n${passages || "(none matched)"}\n\n${summary ? `EARLIER IN THIS CONVERSATION (summary)\n${summary}\n\n` : ""}${history ? `CONVERSATION SO FAR\n${history}\n\n` : ""}STUDENT\n${input.question}${input.sent.length > 0 ? "\n\n(Cite the passages you use as [P1], [P2], right after each claim.)" : ""}` }],
  };
}

export interface PlanInput {
  env: Env;
  mode: TutorMode;
  web: boolean;
  question: string;
  scopeTokens: number;
  passageCount: number;
  threadTokens: number;
  /** Tokens of the rolling summary, when the thread has one: with it the thread no longer has to move to the cloud for being long. */
  summaryTokens?: number;
  /** The language of the answer: another language than English needs the cloud, which changes whether the turn can run. */
  language?: string;
  /** Tokens of the last two exchanges, which a device turn carries. */
  recentTokens?: number;
  /** Tokens of the course card, which every turn carries. */
  cardTokens?: number;
}

/**
 * What to tell the learner, at once, when the plan has nowhere to run the turn (no connection and no usable on-device model,
 * the allowance used up, or a workspace that keeps answers on the device). The tutor does not queue a turn: nothing would show
 * its answer when it ran, so promising "it will wait" would be false. Null when the plan can run.
 */
export function cannotRunReason(plan: Pick<ContextPlan, "target" | "decision">, env: Pick<Env, "online" | "device">, language?: string): string | null {
  if (plan.target !== null) return null;
  // Another language than English needs the cloud, so the device model is not the reason: say what is.
  if (language && !isEnglish(language) && !env.online) return `You are offline, and answers in ${languageName(language)} need the cloud. Ask again when you are back online.`;
  const device = env.device === "downloading" ? "the on-device model is still downloading" : env.device === "unavailable" ? "this browser has no on-device model" : "the on-device model is not ready";
  const d = plan.decision;
  if (d.action === "reject" && d.code === "CLOUD_LIMIT_REACHED") return `Cloud answers are paused for now and ${device}, so the tutor cannot answer yet.`;
  if (d.action === "reject" && d.code === "NEEDS_LOCAL_MODEL") return `Answers stay on this device here, and ${device}, so the tutor cannot answer yet.`;
  if (d.action === "reject" && d.code === "NEEDS_CLOUD_BUT_DEVICE_ONLY") return "This needs the cloud, but answers stay on this device here.";
  if (!env.online) return `You are offline and ${device}, so the tutor cannot answer. Ask again when you are back online.`;
  return `The tutor cannot answer right now: ${device}. Try again in a moment.`;
}

/** The one place the shape of a turn is decided: retrieve a few passages (device) or give the whole course (cloud). It only reads numbers. */
export function planTurn(input: PlanInput): ContextPlan {
  return planContext(
    { kind: "tutor.turn", mode: input.mode, scope: { tokens: input.scopeTokens, kind: "passages" }, ...(input.language && !isEnglish(input.language) ? { needs: ["non-english" as const] } : {}) },
    input.env,
    {
      scopeTokens: input.scopeTokens,
      passageCount: input.passageCount,
      questionTokens: Math.ceil(input.question.length / 4),
      threadTokens: input.threadTokens,
      ...(input.summaryTokens ? { summaryTokens: input.summaryTokens } : {}),
      ...(input.recentTokens ? { recentTokens: input.recentTokens } : {}),
      ...(input.cardTokens ? { cardTokens: input.cardTokens } : {}),
      web: input.web,
    },
  );
}

/** History to carry: the last `exchanges` question and answer pairs. */
export function recentHistory<T extends { role: "user" | "tutor" }>(messages: readonly T[], exchanges: number): T[] {
  return messages.slice(-exchanges * 2);
}

// ------------------------------------------------------------------------------------------------ visuals

export const VISUAL_KINDS = {
  diagram: { label: "Draw this", schema: FlowBlockSchema, ask: "a flow diagram (nodes and arrows) of the key idea: at most 10 nodes, short labels, ids in lowercase letters, digits and hyphens, edges only between node ids you define. Layout: dag for steps or stages with arrows only going forward, tree for a hierarchy, radial only when the last step leads back to the first (a cycle). Leave out link on every node" },
  table: { label: "Make a table", schema: TableBlockSchema, ask: "a comparison table of the key terms or options" },
  steps: { label: "Show the steps", schema: StepsBlockSchema, ask: "the worked steps, one short step each, with a math expression where the subject has one" },
  cards: { label: "Make flashcards", schema: CardsBlockSchema, ask: "up to 6 flashcards (front: a question; back: a short answer) on the key points" },
  quiz: { label: "Quiz me on this", schema: QuizBlockSchema, ask: "a quiz of up to 3 multiple-choice questions with 3 or 4 choices each, the index of the right choice, and a one-line explanation" },
  chart: { label: "Chart it", schema: ChartBlockSchema, ask: "a chart of the numbers the answer talks about; only use numbers that are in the answer" },
  plot: { label: "Plot it", schema: PlotBlockSchema, ask: "a plot (type \"plot\") of the function or functions the answer talks about, using only x, numbers, pi, e, + - * / ^, parentheses and sin cos tan sqrt abs ln log exp step; step(x - a) is 0 before a and 1 from a on, so write a function that changes at a point with it (for example, on a 4 m beam with a 20 kN load at its middle, shear force 10 - 20*step(x - 2) and bending moment 10*x - 20*(x - 2)*step(x - 2), with x from 0 to 4); where the answer uses symbols such as L, w or P, pick example numbers and name them in the title; set x over exactly the range the functions describe (a beam: from one end to the other) and leave y out so the plot fits every function" },
  geometry: { label: "Draw the figure", schema: GeometryBlockSchema, ask: "the geometric figure the answer describes: points with coordinates first, then segments, circles, polygons or angles that refer to those point ids" },
  code: { label: "Show the code", schema: CodeBlockSchema, ask: "a short, complete example program of the idea (at most 25 lines); prefer javascript with runnable true and console.log output, so the student can run it" },
  mermaid: { label: "Sequence or ER diagram", schema: MermaidBlockSchema, ask: "a Mermaid diagram as source text, only for a sequence, state, class or ER diagram: it must start with sequenceDiagram, stateDiagram-v2, classDiagram, erDiagram or flowchart; short labels, no click lines, no HTML" },
  sim: { label: "Simulate it", schema: SimBlockSchema, ask: `an interactive simulation, choosing ONE of ${Object.keys(SIM_SPECS).join(", ")} that fits the answer and numbers inside these bounds: ${JSON.stringify(SIM_SPECS)}` },
} as const;
export type VisualKind = keyof typeof VISUAL_KINDS;

/** A node id as the schema wants it: lowercase letters, digits, - and _, at most 40. */
const tidyId = (id: string): string => id.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "n";

/**
 * The on-device model's flow diagrams fail the flow schema for reasons that are not worth a repair round (about 30 s on the
 * device, then a cloud call that may not be there): a loop drawn as "tree" or "dag" (the water cycle), ids written as "A" or
 * "Step 1", and `link` set to made-up unit ids. Those three are put right here, deterministically: a loop becomes the radial
 * map it is, ids are folded to the allowed characters in the nodes and the edges alike, and a link (which only means something
 * for a real unit, and the model cannot know one) is dropped. Anything else is left for the schema to judge.
 */
export function tidyFlows(value: unknown): unknown {
  if (typeof value !== "object" || value === null || !Array.isArray((value as { blocks?: unknown }).blocks)) return value;
  const env = value as { blocks: unknown[] };
  // A visual task asks for exactly one block; a device model sometimes adds a second or third. The first is the answer.
  return { v: (env as { v?: unknown }).v, blocks: env.blocks.slice(0, 1).map(tidyBlock) };
}

const NODE_KINDS = ["step", "decision", "concept", "unit", "start", "end"];
const only = (o: Record<string, unknown>, keys: string[]): Record<string, unknown> => Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, o[k]]));

/** Names a model gives a block type instead of the schema's own (seen: "function_plot" for a plot). */
const TYPE_ALIASES: Record<string, string> = {
  function_plot: "plot", functionplot: "plot", function_graph: "plot", plot2d: "plot", plot_2d: "plot", line_plot: "plot", graph: "plot",
  flowchart: "flow", flow_chart: "flow", flow_diagram: "flow",
  bar_chart: "chart", line_chart: "chart", pie_chart: "chart",
};

/** One block of any kind: a flow, a chart or a geometry figure has its own safe fixes; every other kind is left to the schema. */
function tidyBlock(raw: unknown): unknown {
  const named = typeof raw === "object" && raw !== null ? (raw as { type?: unknown }).type : undefined;
  const alias = typeof named === "string" && Object.hasOwn(TYPE_ALIASES, named.toLowerCase()) ? TYPE_ALIASES[named.toLowerCase()] : undefined;
  const b = alias ? { ...(raw as Record<string, unknown>), type: alias } : raw;
  const type = alias ?? named;
  return type === "chart" ? tidyChartBlock(b) : type === "geometry" ? tidyGeometryBlock(b) : tidyFlowBlock(b);
}

type Point = { x?: unknown; y?: unknown };
type Series = { name?: unknown; points?: unknown };

/**
 * A chart the schema refuses for two reasons a device model often gets wrong. Categories (months, names) on the x axis of a
 * line, area or scatter chart, which need numbers there: the same data is a bar chart. And a pie written as one series per slice,
 * where the schema wants one series of slices: the slices are joined, each series name becoming the label of its one value.
 */
function tidyChartBlock(b: unknown): unknown {
  const c = b as { kind?: unknown; series?: unknown };
  if (!Array.isArray(c.series)) return b;
  const series = c.series as Series[];
  const points = (x: Series): Point[] => (Array.isArray(x?.points) ? (x.points as Point[]) : []);
  if (c.kind === "pie" && series.length > 1 && series.every((x) => points(x).length === 1 && typeof x.name === "string")) {
    return { ...c, series: [{ name: "Share", points: series.map((x) => ({ x: x.name, y: points(x)[0]?.y })) }] };
  }
  if ((c.kind === "line" || c.kind === "area" || c.kind === "scatter") && series.some((x) => points(x).some((p) => typeof p?.x !== "number"))) return { ...c, kind: "bar" };
  return b;
}

/** Point ids written as "A" or "Step 1", folded to the allowed characters wherever a point is named. */
function tidyGeometryBlock(b: unknown): unknown {
  const g = b as { objects?: unknown };
  if (!Array.isArray(g.objects)) return b;
  const id = (v: unknown): unknown => (typeof v === "string" ? tidyId(v) : v);
  const objects = g.objects.map((o) => {
    if (typeof o !== "object" || o === null) return o;
    const x = { ...(o as Record<string, unknown>) };
    for (const k of ["id", "from", "to", "center", "a", "vertex", "b"]) if (k in x) x[k] = id(x[k]);
    if (Array.isArray(x.points)) x.points = x.points.map(id);
    return x;
  });
  return { ...g, objects };
}

function tidyFlowBlock(b: unknown): unknown {
  if (typeof b !== "object" || b === null) return b;
  const f = b as { type?: unknown; layout?: unknown; nodes?: unknown; edges?: unknown };
  if (f.type !== "flow" || !Array.isArray(f.nodes) || !Array.isArray(f.edges)) return b;
  const idOf = (v: unknown): unknown => (typeof v === "string" ? tidyId(v) : v);
  // Only the fields the schema knows are kept (an extra key such as "extra" or "color" says nothing the screen could draw),
  // `link` is not among them, and a node kind the schema does not list is a plain step.
  const nodes = f.nodes.map((n) => {
    if (typeof n !== "object" || n === null) return n;
    const kept = only(n as Record<string, unknown>, ["id", "label", "kind", "detail"]);
    if ("kind" in kept && !NODE_KINDS.includes(kept.kind as string)) kept.kind = "step";
    return { ...kept, id: idOf(kept.id) };
  });
  const edges = f.edges.map((e) => {
    if (typeof e !== "object" || e === null) return e;
    const kept = only(e as Record<string, unknown>, ["from", "to", "label"]);
    return { ...kept, from: idOf(kept.from), to: idOf(kept.to) };
  });
  const ids = nodes.flatMap((n) => (typeof (n as { id?: unknown } | null)?.id === "string" ? [(n as { id: string }).id] : []));
  // An arrow to or from a node that was never drawn cannot be drawn either, so it is left out rather than failing the diagram.
  const idSet = new Set(ids);
  const drawable = edges.filter((e) => {
    const { from, to } = (e ?? {}) as { from?: unknown; to?: unknown };
    return typeof from !== "string" || typeof to !== "string" || (idSet.has(from) && idSet.has(to));
  });
  const pairs = drawable.flatMap((e) => {
    const { from, to } = (e ?? {}) as { from?: unknown; to?: unknown };
    return typeof from === "string" && typeof to === "string" ? [{ from, to }] : [];
  });
  const known = f.layout === "tree" || f.layout === "radial" || f.layout === "dag";
  const layout = f.layout !== "radial" && findCycle(ids, pairs) ? "radial" : known ? f.layout : undefined;
  return { ...only(f as Record<string, unknown>, ["type", "title"]), ...(layout === undefined ? {} : { layout }), nodes, edges: drawable };
}

/** What a visual task's answer is checked against: the envelope, with the flows of a device model tidied first (see tidyFlows). */
export const VisualAnswerSchema = z.preprocess(tidyFlows, VisualEnvelopeSchema) as unknown as z.ZodType<z.infer<typeof VisualEnvelopeSchema>>;

/**
 * The simulation's `params` is a record of numbers, which JSON Schema writes with `propertyNames` and `additionalProperties`.
 * Chrome's on-device model refuses a response constraint that has them ("NotSupportedError: The request is invalid"), so every
 * "Simulate it" on the device failed before it started. The device is told the same thing the other way round: an object whose
 * properties are the parameter names of the simulations, each a number. The schema the answer is checked against is unchanged.
 */
function deviceSafeSimParams(schema: Record<string, unknown>): void {
  const names = [...new Set(Object.values(SIM_SPECS).flatMap((spec) => Object.keys(spec)))];
  const params = { type: "object", properties: Object.fromEntries(names.map((n) => [n, { type: "number" }])) };
  const items = ((schema.properties as Record<string, { items?: { properties?: Record<string, unknown> } }> | undefined)?.blocks)?.items;
  if (items?.properties) items.properties.params = params;
}

/** One block, asked for by its kind and with a schema for that kind alone: a union of every block type is refused as too heavy. */
export function visualTask(kind: VisualKind, answer: string, question: string): Task {
  const spec = VISUAL_KINDS[kind];
  const wrapper = z.object({ v: z.literal(1), blocks: z.array(spec.schema as unknown as z.ZodType).min(1).max(1) });
  const schema = lightSchema(z.toJSONSchema(wrapper, { unrepresentable: "any", io: "input" })) as Record<string, unknown>;
  if (kind === "sim") deviceSafeSimParams(schema);
  return {
    kind: "visual.block",
    urgency: "interactive",
    schema,
    system: "You turn a tutor's answer into one visual for a student. Return JSON only: {\"v\":1,\"blocks\":[ONE block]}. Use only what the answer says. Plain text in every field, no HTML.",
    parts: [{ type: "text", text: `QUESTION\n${question.slice(0, 600)}\n\nANSWER\n${answer.slice(0, 4000)}\n\nMake ${spec.ask}.` }],
  };
}

export type { Passage };
