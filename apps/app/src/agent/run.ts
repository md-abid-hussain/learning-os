import { runAgent, type AgentStep, type Kernel, type Turn } from "@learning-os/kernel";
import { ProposalSchema, type AgentRef, type AgentStepLite, type Proposal, type ThreadSurface } from "@learning-os/schema";
import { liveText, splitGeneral } from "./general";
import { agentSystemPrompt } from "./prompt";
import { readRefs, RefRegistry, hostOf } from "./refs";
import { createStudyTools, type AgentScope } from "./tools";

/** Limits for one question (plan 3.3): up to 8 model turns and a token cap. */
export const STUDY_AGENT_LIMITS = { maxSteps: 8, maxTokens: 150_000, maxToolCallsPerStep: 8 } as const;

export type LiveEvent =
  /** A tool started: the line the screen shows while it runs ("Searching the web…"). */
  | { type: "step-start"; key: string; label: string }
  | { type: "step-done"; key: string; step: AgentStepLite }
  /** The text of the model's current turn so far (a turn that ends in tool calls is replaced by the next one). */
  | { type: "text"; text: string };

export interface PriorMessage {
  role: "user" | "tutor";
  text: string;
}

export interface StudyRunOptions {
  question: string;
  surface: ThreadSurface;
  scope: AgentScope;
  kernel: Kernel;
  /** Earlier messages of the thread, oldest first. */
  history?: readonly PriorMessage[];
  courseTitle?: string;
  /** The course's outline, so questions about the course itself are answered from it. */
  outline?: string;
  /** Extra instructions (the Tutor's mode). */
  extra?: string;
  signal?: AbortSignal;
  onEvent?: (event: LiveEvent) => void;
}

export interface StudyAnswer {
  status: "done" | "awaiting" | "stopped" | "failed" | "limit";
  text: string;
  /** Answered from general knowledge: the screen tags it (the model's mark is taken out of `text`). */
  general: boolean;
  refs: AgentRef[];
  steps: AgentStepLite[];
  proposals: Proposal[];
  /** Google's Search suggestions for every web search behind the answer, joined. */
  searchEntry?: string;
  /** Pages the agent opened, in order: the screen navigates to the last one. */
  opens: { route: string; label: string }[];
  error?: unknown;
  latencyMs: number;
}

const str = (v: unknown) => (typeof v === "string" ? v : "");
const quoted = (raw: string) => {
  const s = raw.replace(/["“”]/g, "").trim();
  return `“${s.length > 48 ? `${s.slice(0, 47)}…` : s}”`;
};
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What the screen says while a tool runs. */
export function runningLabel(tool: string, args: Record<string, unknown>): string {
  switch (tool) {
    case "list_library":
      return "Looking at your library…";
    case "search_library":
      return `Searching your library for ${quoted(str(args.query))}…`;
    case "read_source":
      return "Reading a source…";
    case "read_unit":
      return "Reading a unit…";
    case "learner_state":
      return "Checking your progress…";
    case "web_search":
      return `Searching the web for ${quoted(str(args.query))}…`;
    case "read_url":
      return /vertexaisearch|google\.com\/url/.test(str(args.url)) ? "Reading a page…" : `Reading ${hostOf(str(args.url))}…`;
    case "open":
      return `Opening ${str(args.label) || "a page"}…`;
    default:
      return "Drafting…";
  }
}

/** The footer line for a finished step ("Searched the web: 5 pages"). */
export function doneLabel(tool: string, args: Record<string, unknown>, response: Record<string, unknown>, outcome: string): string {
  if (outcome !== "ok" || typeof response.error === "string") {
    const what = runningLabel(tool, args).replace(/…$/, "");
    return `${what}: ${outcome === "refused" ? "not allowed" : "did not work"}`;
  }
  const count = (key: string) => (Array.isArray(response[key]) ? (response[key] as unknown[]).length : 0);
  switch (tool) {
    case "list_library":
      return `Looked at your library: ${plural(count("courses"), "course")}, ${plural(count("sources"), "source")}`;
    case "search_library":
      return count("results") ? `Searched your library for ${quoted(str(args.query))}: ${plural(count("results"), "passage")}` : `Searched your library for ${quoted(str(args.query))}: no match`;
    case "read_source":
      return `Read ${quoted(str(response.title))}${Number(response.parts) > 1 ? ` (part ${String(response.part)} of ${String(response.parts)})` : ""}`;
    case "read_unit":
      return `Read ${quoted(str(response.title) || str(response.unit))}`;
    case "learner_state":
      return "Checked your progress";
    case "web_search":
      return `Searched the web for ${quoted(str(args.query))}: ${plural(count("pages"), "page")}`;
    case "read_url":
      return `Read ${quoted(str(response.title) || hostOf(str(args.url)))}${Number(response.parts) > 1 ? ` (part ${String(response.part)} of ${String(response.parts)})` : ""}`;
    case "open":
      return `Opened ${str(args.label)}`;
    case "propose_source":
      return `Suggested a source: ${quoted(str(args.title))}`;
    case "propose_note":
      return `Drafted a note: ${quoted(str(args.title))}`;
    case "propose_course":
      return `Drafted a course: ${quoted(str(args.title))}`;
    case "propose_build":
      return "Planned a build";
    default:
      return tool;
  }
}

/** Earlier messages as model turns: text only, the last dozen, alternating and starting with the learner. */
export function historyTurns(history: readonly PriorMessage[]): Turn[] {
  const turns: Turn[] = [];
  for (const m of history.slice(-12)) {
    const role = m.role === "user" ? "user" : "model";
    const text = m.text.trim().slice(0, 4000);
    if (!text) continue;
    const last = turns[turns.length - 1];
    if (last?.role === role) last.parts.push({ type: "text", text });
    else turns.push({ role, parts: [{ type: "text", text }] });
  }
  while (turns[0]?.role === "model") turns.shift();
  // The new question is the next user turn, so the history must end with the model.
  if (turns[turns.length - 1]?.role === "user") turns.pop();
  return turns;
}

/** One question to the study agent, on the cloud through the Kernel. Never throws: a failure comes back as status "failed". */
export async function runStudyAgent(o: StudyRunOptions): Promise<StudyAnswer> {
  const started = Date.now();
  const refs = new RefRegistry();
  const entries: string[] = [];
  const opens: { route: string; label: string }[] = [];
  const tools = createStudyTools({
    scope: o.scope,
    refs,
    kernel: o.kernel,
    onSearchEntry: (html) => entries.length < 4 && entries.push(html),
    onOpen: (route, label) => opens.push({ route, label }),
  });
  const steps: AgentStepLite[] = [];
  // Calls of one turn run at once and often have no id: each call object gets its own key for the live list.
  const keys = new WeakMap<object, string>();
  let counter = 0;
  const begun = new Set<string>();
  const keyOf = (call: object) => {
    if (!keys.has(call)) keys.set(call, `k${(counter += 1)}`);
    return keys.get(call)!;
  };
  let turnText = "";
  let currentTurn = 0;
  const result = await runAgent({
    kernel: o.kernel,
    system: agentSystemPrompt({ surface: o.surface, web: o.scope.web, courseTitle: o.courseTitle, outline: o.outline, extra: o.extra }),
    tools,
    history: historyTurns(o.history ?? []),
    input: [{ type: "text", text: o.question }],
    limits: STUDY_AGENT_LIMITS,
    urgency: "interactive",
    signal: o.signal,
    onText: (chunk, turn) => {
      if (turn !== currentTurn) {
        currentTurn = turn;
        turnText = "";
      }
      turnText += chunk;
      o.onEvent?.({ type: "text", text: liveText(turnText) });
    },
    onToolStart: (call) => {
      begun.add(keyOf(call));
      o.onEvent?.({ type: "step-start", key: keyOf(call), label: runningLabel(call.name, call.args) });
    },
    onStep: (step: AgentStep) => {
      if (step.type === "model" && step.calls.length > 0) o.onEvent?.({ type: "text", text: "" });
      if (step.type !== "tool") return;
      const lite: AgentStepLite = { tool: step.call.name.slice(0, 64), label: doneLabel(step.call.name, step.call.args, step.response, step.outcome).slice(0, 200), outcome: step.outcome === "ok" && typeof step.response.error !== "string" ? "ok" : step.outcome === "refused" ? "refused" : "error" };
      steps.push(lite);
      // A refused or invalid call never started: it gets its line now, so the live list matches the saved one.
      if (!begun.has(keyOf(step.call))) o.onEvent?.({ type: "step-start", key: keyOf(step.call), label: lite.label });
      o.onEvent?.({ type: "step-done", key: keyOf(step.call), step: lite });
    },
  });
  const proposals = result.proposals.flatMap((p) => {
    const parsed = ProposalSchema.safeParse(p);
    return parsed.success ? [parsed.data] : [];
  });
  const marked = splitGeneral(result.text);
  const cited = readRefs(marked.text, refs);
  // A run that ends in a proposal often writes no text to cite from; the pages it read are what the card rests on
  // ("Based on 5 pages" in New course), so they are kept with it: the cited ones first, then every other page it read.
  const kept = proposals.length > 0 ? [...cited.refs, ...refs.webPages().filter((w) => !cited.refs.some((c) => c.label === w.label))].slice(0, 40) : cited.refs;
  const status: StudyAnswer["status"] =
    result.status === "done" ? "done" : result.status === "awaiting" ? "awaiting" : result.status === "aborted" ? "stopped" : result.status === "failed" ? "failed" : "limit";
  return {
    status,
    text: cited.text,
    general: marked.general,
    refs: kept,
    steps,
    proposals,
    ...(entries.length ? { searchEntry: entries.join("\n") } : {}),
    opens,
    ...(result.error !== undefined ? { error: result.error } : {}),
    latencyMs: Date.now() - started,
  };
}
