import { z, type ZodType } from "zod";
import { isAbortError } from "./ratelimit";
import type { DoneResult, Kernel } from "./kernel";
import type { CloudNeed, FunctionCall, FunctionDeclaration, Part, TaskKind, Trace, Turn } from "./types";

/**
 * The agent runner (ADR-010): a bounded tool loop on Firebase AI Logic function calling.
 *
 * - Every turn goes through the Kernel, so it is routed to the cloud (function calling does not exist on the
 *   device), paced, retried, and traced like any other call. Offline, a turn is rejected, not queued.
 * - The model can only ask for tools on the allowlist the caller passes. Anything else is refused and the
 *   refusal is returned to the model as the tool result.
 * - A handler that throws does not stop the loop: the error text goes back to the model.
 * - Model output is data. It is never evaluated, and handlers are the only code that runs.
 */

export interface AgentTool<Args = unknown> {
  /** Letters, digits, underscores and dashes; at most 64 characters. */
  name: string;
  description: string;
  /** The parameters the model must supply. Arguments are validated against it before the handler runs. */
  parameters: ZodType<Args>;
  handler: (args: Args, ctx: { signal?: AbortSignal; step: number }) => Promise<unknown>;
  /**
   * A tool that ends the loop (a proposal for the learner). It still runs on the last turn the limits allow, so a proposal
   * made then is not lost; other calls on that turn are not run, since no turn is left to use their results.
   */
  final?: boolean;
}

export interface AgentLimits {
  /** Model turns, including the final answer. Default 8. */
  maxSteps: number;
  /** Input plus output tokens across all turns. Default 200,000. */
  maxTokens: number;
  /** Output cap for one turn. */
  maxOutputTokensPerStep?: number;
  /** Tool calls honoured in one turn; the rest are refused. Default 8. */
  maxToolCallsPerStep: number;
}

export const DEFAULT_AGENT_LIMITS: AgentLimits = { maxSteps: 8, maxTokens: 200_000, maxToolCallsPerStep: 8 };

/** A tool result larger than this is cut before it goes back to the model. */
export const MAX_TOOL_RESULT_CHARS = 20_000;

export type ToolOutcome = "ok" | "refused" | "invalid-args" | "error";

/**
 * What a tool handler returns to end the loop and wait for the learner: a proposal (add a source, save a note, start a
 * course, build units) is shown as a card to approve, edit or dismiss, so nothing is written without a click. The model
 * is told the proposal is with the learner (`response`), and the run ends with status "awaiting" once every call of that
 * turn has run.
 */
export class AgentPause<P = unknown> {
  constructor(
    public readonly proposal: P,
    public readonly response: Record<string, unknown> = { status: "Shown to the learner to approve. Stop here." },
  ) {}
}

/** Wrap a proposal so the runner stops after this turn. */
export const pauseFor = <P>(proposal: P, response?: Record<string, unknown>): AgentPause<P> => new AgentPause(proposal, response);

export type AgentStep =
  | { type: "model"; index: number; text: string; calls: FunctionCall[]; result: DoneResult }
  | { type: "tool"; index: number; /** The model step that asked for this call. */ modelIndex: number; call: FunctionCall; outcome: ToolOutcome; response: Record<string, unknown>; durationMs: number };

export interface AgentOptions {
  kernel: Kernel;
  system: string;
  /** Earlier turns of the conversation (a saved thread), before `input`. */
  history?: Turn[];
  /** The allowlist. The model cannot call anything that is not here. */
  tools: AnyTool[];
  input: Part[];
  limits?: Partial<AgentLimits>;
  signal?: AbortSignal;
  /** Called for every model turn and every tool call, as it happens. */
  onStep?: (step: AgentStep) => void;
  /** Called as a tool call starts, before its handler runs, so a screen can say "Searching the web…" while it waits. */
  onToolStart?: (call: FunctionCall, modelIndex: number) => void;
  /**
   * The model's text as it streams, for every turn. A turn that ends in tool calls may write a line first ("Let me look"):
   * `turn` tells turns apart, so a screen shows the text of the latest turn and drops a turn's text if it ends in calls.
   */
  onText?: (chunk: string, turn: number) => void;
  /** "interactive" for a question someone is waiting on (paced ahead of background work). Default "background". */
  urgency?: "interactive" | "background";
  kind?: TaskKind;
  /** Extra capabilities, for example "deep" for the deep model. */
  needs?: CloudNeed[];
  codeExecution?: boolean;
  searchGrounding?: boolean;
  now?: () => number;
}

/** "awaiting": a tool proposed something and the run stopped to wait for the learner (see `AgentPause`). */
export type AgentStatus = "done" | "awaiting" | "max-steps" | "max-tokens" | "aborted" | "failed";

export interface AgentResult {
  status: AgentStatus;
  /** The last text the model wrote. */
  text: string;
  steps: AgentStep[];
  usage: { inTokens: number; outTokens: number; thoughtTokens: number; modelCalls: number; /** True when any turn had no counts from the SDK and the Kernel estimated them. */ estimated: boolean };
  /** The Kernel trace of every model turn, in order: where each ran, the model, the latency and the attempts. */
  traces: Trace[];
  /** Set when status is "failed": a KernelError, RateLimitedError or similar. */
  error?: unknown;
  /** What the tools proposed, in order, when status is "awaiting". */
  proposals: unknown[];
}

/** A tool with any argument type, so a list can mix tools. Arguments are validated at run time. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyTool = AgentTool<any>;

const TOOL_NAME = /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/;

/** The model-facing description of a tool: its name and a JSON schema for its parameters. */
export function toDeclaration(tool: AnyTool): FunctionDeclaration {
  const schema = z.toJSONSchema(tool.parameters as ZodType, { io: "input" }) as Record<string, unknown>;
  delete schema.$schema;
  return { name: tool.name, description: tool.description, parameters: schema };
}

function truncateResponse(value: unknown): Record<string, unknown> {
  let json: string;
  try {
    json = JSON.stringify(value ?? null) ?? "null";
  } catch {
    return { error: "The tool result could not be serialised." };
  }
  if (json.length > MAX_TOOL_RESULT_CHARS) {
    return { truncated: true, note: `The result was cut to ${MAX_TOOL_RESULT_CHARS} characters.`, preview: json.slice(0, MAX_TOOL_RESULT_CHARS) };
  }
  const parsed: unknown = JSON.parse(json);
  return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : { result: parsed };
}

export async function runAgent(options: AgentOptions): Promise<AgentResult> {
  const limits: AgentLimits = { ...DEFAULT_AGENT_LIMITS, ...options.limits };
  const now = options.now ?? (() => Date.now());
  const byName = new Map<string, AnyTool>();
  for (const tool of options.tools) {
    if (!TOOL_NAME.test(tool.name)) throw new Error(`Invalid tool name: ${tool.name}`);
    if (byName.has(tool.name)) throw new Error(`Duplicate tool name: ${tool.name}`);
    byName.set(tool.name, tool);
  }
  const functions = options.tools.map(toDeclaration);

  const steps: AgentStep[] = [];
  const usage = { inTokens: 0, outTokens: 0, thoughtTokens: 0, modelCalls: 0, estimated: false };
  const traces: Trace[] = [];
  const emit = (step: AgentStep) => {
    steps.push(step);
    options.onStep?.(step);
  };
  const proposals: unknown[] = [];
  const finish = (status: AgentStatus, text: string, error?: unknown): AgentResult => ({
    status,
    text,
    steps,
    usage,
    traces,
    proposals,
    ...(error !== undefined ? { error } : {}),
  });

  const history: Turn[] = [...(options.history ?? [])];
  let pending: Part[] = options.input;
  let lastText = "";
  let index = 0;

  for (let turn = 1; turn <= limits.maxSteps; turn += 1) {
    if (options.signal?.aborted) return finish("aborted", lastText);

    let result: DoneResult;
    try {
      const run = await options.kernel.run({
        kind: options.kind ?? "agent",
        system: options.system,
        parts: pending,
        history: history.length > 0 ? [...history] : undefined,
        functions: functions.length > 0 ? functions : undefined,
        codeExecution: options.codeExecution,
        searchGrounding: options.searchGrounding,
        // Function calling exists only in the cloud. A turn that cannot run now is rejected, not queued:
        // a queued turn would resume a conversation the caller has already given up on.
        needs: ["tools.functions", ...(options.needs ?? [])],
        queueIfOffline: false,
        urgency: options.urgency ?? "background",
        maxOutputTokens: limits.maxOutputTokensPerStep,
        signal: options.signal,
      }, options.onText ? (chunk) => options.onText?.(chunk, turn) : undefined);
      if (run.status === "queued") return finish("failed", lastText, new Error("The Kernel queued an agent turn, which is not supported."));
      result = run;
    } catch (error) {
      return isAbortError(error) ? finish("aborted", lastText) : finish("failed", lastText, error);
    }

    usage.modelCalls += 1;
    usage.inTokens += result.usage.inTokens;
    usage.outTokens += result.usage.outTokens;
    usage.thoughtTokens += result.usage.thoughtTokens ?? 0;
    usage.estimated ||= result.usage.estimated;
    traces.push(result.trace);
    lastText = result.text;
    const calls = result.functionCalls ?? [];
    index += 1;
    const modelIndex = index;
    emit({ type: "model", index, text: result.text, calls, result });

    if (calls.length === 0) return finish("done", result.text);
    const limit: AgentStatus | null = usage.inTokens + usage.outTokens >= limits.maxTokens ? "max-tokens" : turn === limits.maxSteps ? "max-steps" : null;
    // At a limit only the final tools (proposals) still run: their result is the learner's card, not another model turn.
    const toRun = limit ? calls.filter((call) => byName.get(call.name)?.final) : calls;
    if (limit && toRun.length === 0) return finish(limit, result.text);

    if (options.signal?.aborted) return finish("aborted", lastText);
    // The calls of one turn are independent (the model asked for them together), so they run at the same time: three page
    // reads take as long as the slowest, not the sum. Steps are reported as each finishes; responses go back in call order.
    let paused = false;
    let aborted = false;
    const runCall = async (call: FunctionCall, position: number): Promise<Part> => {
      const started = now();
      let outcome: ToolOutcome;
      let response: Record<string, unknown>;
      const tool = byName.get(call.name);
      if (!tool || position >= limits.maxToolCallsPerStep) {
        outcome = "refused";
        response = {
          error: tool
            ? `Too many tool calls in one turn; at most ${limits.maxToolCallsPerStep} are run.`
            : `The tool "${call.name}" is not available. Available tools: ${[...byName.keys()].join(", ") || "none"}.`,
        };
      } else {
        const parsed = (tool.parameters as ZodType).safeParse(call.args);
        if (!parsed.success) {
          outcome = "invalid-args";
          response = { error: `Invalid arguments for "${call.name}": ${parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ")}` };
        } else {
          try {
            options.onToolStart?.(call, modelIndex);
            const value = await tool.handler(parsed.data, { signal: options.signal, step: turn });
            if (value instanceof AgentPause) {
              proposals.push(value.proposal);
              paused = true;
              response = truncateResponse(value.response);
            } else {
              response = truncateResponse(value);
            }
            outcome = "ok";
          } catch (error) {
            if (isAbortError(error)) aborted = true;
            outcome = "error";
            response = { error: error instanceof Error ? error.message : String(error) };
          }
        }
      }
      if (!aborted) {
        index += 1;
        emit({ type: "tool", index, modelIndex, call, outcome, response, durationMs: now() - started });
      }
      return { type: "functionResponse", name: call.name, response, ...(call.id ? { id: call.id } : {}) };
    };
    const responses = await Promise.all(toRun.map((call) => runCall(call, calls.indexOf(call))));
    if (aborted || options.signal?.aborted) return finish("aborted", lastText);
    // A proposal waits for the learner: the loop ends here, after every call of this turn has run.
    if (paused) return finish("awaiting", result.text);
    if (limit) return finish(limit, result.text);

    history.push({ role: "user", parts: pending });
    history.push({
      role: "model",
      parts: [
        ...(result.text ? [{ type: "text" as const, text: result.text }] : []),
        ...calls.map((call) => ({ type: "functionCall" as const, name: call.name, args: call.args, ...(call.id ? { id: call.id } : {}), ...(call.thoughtSignature ? { thoughtSignature: call.thoughtSignature } : {}) })),
      ],
    });
    pending = responses;
  }

  return finish("max-steps", lastText);
}
