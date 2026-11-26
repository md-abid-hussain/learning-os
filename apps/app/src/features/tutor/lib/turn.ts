import { planContext, type ContextPlan, type Env, type Task, type TutorMode } from "@learning-os/kernel";
import { CardsBlockSchema, CodeBlockSchema, FlowBlockSchema, GeometryBlockSchema, MermaidBlockSchema, PlotBlockSchema, SIM_SPECS, SimBlockSchema, QuizBlockSchema, StepsBlockSchema, TableBlockSchema, ChartBlockSchema, type Passage } from "@learning-os/schema";
import { z } from "zod";
import { lightSchema } from "@/features/course/lib/syllabus";
import type { Sent } from "@/features/library/lib/ask";

export const MODE_INFO: Record<TutorMode, { label: string; hint: string; instruction: string }> = {
  guide: {
    label: "Guide me",
    hint: "Asks you questions and gives one hint at a time",
    instruction:
      "You are a Socratic tutor. Do NOT give the final answer first. Ask ONE short question that moves the learner a step forward, or give ONE small hint. " +
      "Give the answer only if the learner has tried, or asks you to show it. Keep it to three sentences.",
  },
  explain: {
    label: "Explain",
    hint: "A direct explanation with an example",
    instruction: "Explain clearly and directly, with one concrete example. Start with the main idea in one sentence. Offer to go simpler or deeper at the end in one short line.",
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
If the passages do not cover the question, say so in one sentence, then help from general knowledge and say that you are doing that.
Write plain sentences, short paragraphs, no headings.`;

export interface TurnInput {
  mode: TutorMode;
  question: string;
  courseTitle: string | null;
  sent: readonly Sent[];
  /** Earlier turns, oldest first. A device turn carries the last two exchanges, a cloud turn up to eight. */
  history: readonly { role: "user" | "tutor"; text: string }[];
  /** Titles of concepts the learner model says are weak, for Quiz me. */
  weak: readonly string[];
  web: boolean;
  /** The rolling summary of what came before `history`, when the thread has one. */
  summary?: string;
}

export function buildTurnTask(input: TurnInput): Task {
  const passages = input.sent.map((s) => `[${s.label}] (${s.source.title})\n${s.passage.text}`).join("\n\n");
  const history = input.history.map((h) => `${h.role === "user" ? "Student" : "Tutor"}: ${h.text.slice(0, 1200)}`).join("\n");
  const tokens = input.sent.reduce((n, s) => n + s.passage.tokens, 0);
  const weak = input.mode === "quiz" && input.weak.length > 0 ? `\nConcepts this student finds hard (quiz these first): ${input.weak.slice(0, 5).join("; ")}.` : "";
  return {
    kind: "tutor.turn",
    mode: input.mode,
    urgency: "interactive",
    ...(input.web ? { searchGrounding: true } : {}),
    system: `${BASE}\n${MODE_INFO[input.mode].instruction}${input.web ? "\nThe web switch is on: you may use Google Search, and say when a claim comes from the web." : ""}\nCourse: ${input.courseTitle ?? "everything the student has added"}.${weak}`,
    scope: { tokens, kind: input.sent.length > 24 ? "whole" : "passages" },
    scopeTrace: { passageIds: input.sent.map((s) => s.passage.id), sourceIds: [...new Set(input.sent.map((s) => s.source.id))], tokens, kind: input.sent.length > 24 ? "whole" : "passages" },
    parts: [{ type: "text", text: `PASSAGES\n${passages || "(none matched)"}\n\n${input.summary ? `EARLIER IN THIS CONVERSATION (summary)\n${input.summary.slice(0, 1200)}\n\n` : ""}${history ? `CONVERSATION SO FAR\n${history}\n\n` : ""}STUDENT\n${input.question}${input.sent.length > 0 ? "\n\n(Cite the passages you use as [P1], [P2], right after each claim.)" : ""}` }],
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
}

/** The one place the shape of a turn is decided: retrieve a few passages (device) or give the whole course (cloud). It only reads numbers. */
export function planTurn(input: PlanInput): ContextPlan {
  return planContext(
    { kind: "tutor.turn", mode: input.mode, scope: { tokens: input.scopeTokens, kind: "passages" } },
    input.env,
    {
      scopeTokens: input.scopeTokens,
      passageCount: input.passageCount,
      questionTokens: Math.ceil(input.question.length / 4),
      threadTokens: input.threadTokens,
      ...(input.summaryTokens ? { summaryTokens: input.summaryTokens } : {}),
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
  diagram: { label: "Draw this", schema: FlowBlockSchema, ask: "a flow diagram (nodes and arrows) of the key idea: at most 10 nodes, short labels, edges only between node ids you define" },
  table: { label: "Make a table", schema: TableBlockSchema, ask: "a comparison table of the key terms or options" },
  steps: { label: "Show the steps", schema: StepsBlockSchema, ask: "the worked steps, one short step each, with a math expression where the subject has one" },
  cards: { label: "Make flashcards", schema: CardsBlockSchema, ask: "up to 6 flashcards (front: a question; back: a short answer) on the key points" },
  quiz: { label: "Quiz me on this", schema: QuizBlockSchema, ask: "a quiz of up to 3 multiple-choice questions with 3 or 4 choices each, the index of the right choice, and a one-line explanation" },
  chart: { label: "Chart it", schema: ChartBlockSchema, ask: "a chart of the numbers the answer talks about; only use numbers that are in the answer" },
  plot: { label: "Plot it", schema: PlotBlockSchema, ask: "a plot of the function or functions the answer talks about, using only x, numbers, pi, e, + - * / ^, parentheses and sin cos tan sqrt abs ln log exp; pick an x range where every function is defined" },
  geometry: { label: "Draw the figure", schema: GeometryBlockSchema, ask: "the geometric figure the answer describes: points with coordinates first, then segments, circles, polygons or angles that refer to those point ids" },
  code: { label: "Show the code", schema: CodeBlockSchema, ask: "a short, complete example program of the idea (at most 25 lines); prefer javascript with runnable true and console.log output, so the student can run it" },
  mermaid: { label: "Sequence or ER diagram", schema: MermaidBlockSchema, ask: "a Mermaid diagram as source text, only for a sequence, state, class or ER diagram: it must start with sequenceDiagram, stateDiagram-v2, classDiagram, erDiagram or flowchart; short labels, no click lines, no HTML" },
  sim: { label: "Simulate it", schema: SimBlockSchema, ask: `an interactive simulation, choosing ONE of ${Object.keys(SIM_SPECS).join(", ")} that fits the answer and numbers inside these bounds: ${JSON.stringify(SIM_SPECS)}` },
} as const;
export type VisualKind = keyof typeof VISUAL_KINDS;

/** One block, asked for by its kind and with a schema for that kind alone: a union of every block type is refused as too heavy. */
export function visualTask(kind: VisualKind, answer: string, question: string): Task {
  const spec = VISUAL_KINDS[kind];
  const wrapper = z.object({ v: z.literal(1), blocks: z.array(spec.schema as unknown as z.ZodType).min(1).max(1) });
  return {
    kind: "visual.block",
    urgency: "interactive",
    schema: lightSchema(z.toJSONSchema(wrapper, { unrepresentable: "any", io: "input" })) as Record<string, unknown>,
    system: "You turn a tutor's answer into one visual for a student. Return JSON only: {\"v\":1,\"blocks\":[ONE block]}. Use only what the answer says. Plain text in every field, no HTML.",
    parts: [{ type: "text", text: `QUESTION\n${question.slice(0, 600)}\n\nANSWER\n${answer.slice(0, 4000)}\n\nMake ${spec.ask}.` }],
  };
}

export type { Passage };
