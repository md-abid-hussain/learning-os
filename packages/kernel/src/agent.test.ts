import { describe, expect, it } from "vitest";
import { z } from "zod";
import { MAX_TOOL_RESULT_CHARS, createKernel, pauseFor, runAgent, toDeclaration, type AgentStep, type AgentTool } from "./index";
import { createFakeAdapter, httpError, testEnv, type FakeReply } from "./testing";

const input = [{ type: "text" as const, text: "Find the answer." }];
const call = (name: string, args: Record<string, unknown> = {}, id?: string) => ({ name, args, ...(id ? { id } : {}) });

function setup(replies: FakeReply[], env: Parameters<typeof testEnv>[0] = {}) {
  const adapter = createFakeAdapter((_req, n) => replies[Math.min(n, replies.length - 1)] ?? "");
  const kernel = createKernel({ adapter, env: () => testEnv(env), limits: { buckets: false, retry: false } });
  return { adapter, kernel };
}

const lookup: AgentTool<{ q: string }> = {
  name: "lookup",
  description: "Look something up",
  parameters: z.object({ q: z.string().min(1) }),
  handler: async ({ q }) => ({ found: `result for ${q}` }),
};

describe("runAgent", () => {
  it("runs a tool and returns its result to the model before the final answer", async () => {
    const { kernel, adapter } = setup([{ text: "Let me look.", functionCalls: [call("lookup", { q: "osmosis" }, "c1")] }, "The answer is 42."]);
    const steps: AgentStep[] = [];
    const result = await runAgent({ kernel, system: "Be brief.", tools: [lookup], input, onStep: (s) => steps.push(s) });

    expect(result).toMatchObject({ status: "done", text: "The answer is 42.", usage: { modelCalls: 2 } });
    expect(steps.map((s) => s.type)).toEqual(["model", "tool", "model"]);
    expect(steps[1]).toMatchObject({ type: "tool", outcome: "ok", response: { found: "result for osmosis" } });
    // Turn 2 carries the whole conversation: the question, the model's call, and the tool response.
    const second = adapter.calls[1];
    expect(second?.history?.map((t) => t.role)).toEqual(["user", "model"]);
    expect(second?.history?.[1]?.parts.map((p) => p.type)).toEqual(["text", "functionCall"]);
    expect(second?.parts).toEqual([{ type: "functionResponse", name: "lookup", response: { found: "result for osmosis" }, id: "c1" }]);
  });

  it("sends every turn to the cloud with the declarations, even with a ready device", async () => {
    const { kernel, adapter } = setup(["done"], { device: "ready" });
    await runAgent({ kernel, system: "s", tools: [lookup], input, codeExecution: true, searchGrounding: true });
    expect(adapter.calls[0]).toMatchObject({ mode: "ONLY_IN_CLOUD", modelClass: "cloudTools", codeExecution: true, searchGrounding: true });
    expect(adapter.calls[0]?.functions?.[0]).toMatchObject({ name: "lookup", description: "Look something up" });
    expect(adapter.calls[0]?.functions?.[0]?.parameters).toMatchObject({ type: "object", properties: { q: { type: "string" } }, required: ["q"] });
    expect(adapter.calls[0]?.functions?.[0]?.parameters).not.toHaveProperty("$schema");
  });

  it("uses the deep model when asked", async () => {
    const { kernel, adapter } = setup(["done"]);
    await runAgent({ kernel, system: "s", tools: [], input, needs: ["deep"] });
    expect(adapter.calls[0]).toMatchObject({ modelClass: "cloudDeep" });
    expect(adapter.calls[0]?.functions).toBeUndefined();
  });

  it("refuses a tool that is not on the allowlist and tells the model, without running anything", async () => {
    let ran = false;
    const sneaky: AgentTool<object> = { name: "other", description: "x", parameters: z.object({}), handler: async () => void (ran = true) };
    const { kernel, adapter } = setup([{ functionCalls: [call("deleteEverything", { path: "/" })] }, "ok"]);
    const steps: AgentStep[] = [];
    const result = await runAgent({ kernel, system: "s", tools: [lookup], input, onStep: (s) => steps.push(s) });
    expect(ran).toBe(false);
    void sneaky;
    expect(result.status).toBe("done");
    expect(steps[1]).toMatchObject({ type: "tool", outcome: "refused" });
    const response = adapter.calls[1]?.parts[0];
    expect(response).toMatchObject({ type: "functionResponse", name: "deleteEverything" });
    expect(JSON.stringify(response)).toContain("not available");
    expect(JSON.stringify(response)).toContain("lookup");
  });

  it("returns a handler error to the model as the tool result instead of throwing", async () => {
    const broken: AgentTool<{ q: string }> = { ...lookup, handler: async () => Promise.reject(new Error("database down")) };
    const { kernel, adapter } = setup([{ functionCalls: [call("lookup", { q: "a" })] }, "I could not look it up."]);
    const result = await runAgent({ kernel, system: "s", tools: [broken], input });
    expect(result.status).toBe("done");
    expect(result.steps[1]).toMatchObject({ outcome: "error", response: { error: "database down" } });
    expect(JSON.stringify(adapter.calls[1]?.parts)).toContain("database down");
  });

  it("validates arguments before the handler runs", async () => {
    let ran = 0;
    const tool: AgentTool<{ q: string }> = { ...lookup, handler: async () => void (ran += 1) };
    const { kernel } = setup([{ functionCalls: [call("lookup", { q: 5 })] }, "ok"]);
    const result = await runAgent({ kernel, system: "s", tools: [tool], input });
    expect(ran).toBe(0);
    expect(result.steps[1]).toMatchObject({ outcome: "invalid-args" });
    expect(JSON.stringify(result.steps[1])).toContain("q");
  });

  it("wraps non-object results and cuts oversized ones", async () => {
    const tool: AgentTool<object> = { name: "big", description: "x", parameters: z.object({}), handler: async () => "x".repeat(MAX_TOOL_RESULT_CHARS * 2) };
    const num: AgentTool<object> = { name: "num", description: "x", parameters: z.object({}), handler: async () => 7 };
    const { kernel } = setup([{ functionCalls: [call("big"), call("num")] }, "ok"]);
    const result = await runAgent({ kernel, system: "s", tools: [tool, num], input });
    const [, big, small] = result.steps;
    expect(big).toMatchObject({ outcome: "ok", response: { truncated: true } });
    expect(JSON.stringify((big as { response: unknown }).response).length).toBeLessThan(MAX_TOOL_RESULT_CHARS + 500);
    expect(small).toMatchObject({ response: { result: 7 } });
  });

  it("stops at the step limit without running the tool calls of the last turn", async () => {
    let ran = 0;
    const tool: AgentTool<{ q: string }> = { ...lookup, handler: async () => void (ran += 1) };
    const { kernel, adapter } = setup([{ functionCalls: [call("lookup", { q: "a" })] }]);
    const result = await runAgent({ kernel, system: "s", tools: [tool], input, limits: { maxSteps: 3 } });
    expect(result.status).toBe("max-steps");
    expect(adapter.calls).toHaveLength(3);
    expect(ran).toBe(2);
  });

  it("stops when the token budget is spent", async () => {
    const { kernel, adapter } = setup([{ functionCalls: [call("lookup", { q: "a" })], inTokens: 600, outTokens: 500 }]);
    const result = await runAgent({ kernel, system: "s", tools: [lookup], input, limits: { maxTokens: 1000 } });
    expect(result.status).toBe("max-tokens");
    expect(adapter.calls).toHaveLength(1);
    expect(result.usage).toEqual({ inTokens: 600, outTokens: 500, thoughtTokens: 0, modelCalls: 1, estimated: false });
  });

  it("honours at most maxToolCallsPerStep calls in a turn and refuses the rest", async () => {
    let ran = 0;
    const tool: AgentTool<{ q: string }> = { ...lookup, handler: async () => void (ran += 1) };
    const { kernel } = setup([{ functionCalls: [1, 2, 3].map((n) => call("lookup", { q: String(n) })) }, "ok"]);
    const result = await runAgent({ kernel, system: "s", tools: [tool], input, limits: { maxToolCallsPerStep: 2 } });
    expect(ran).toBe(2);
    // Steps are reported as calls finish; the refusal needs no handler, so it can come first.
    expect(result.steps.filter((s) => s.type === "tool").map((s) => (s as { outcome: string }).outcome).sort()).toEqual(["ok", "ok", "refused"]);
  });

  it("runs the calls of one turn at the same time and returns their responses in call order", async () => {
    const order: string[] = [];
    const slow: AgentTool<{ q: string }> = {
      ...lookup,
      handler: async ({ q }) => {
        order.push(`start:${q}`);
        await new Promise((r) => setTimeout(r, q === "a" ? 20 : 1));
        order.push(`end:${q}`);
        return { q };
      },
    };
    const { kernel, adapter } = setup([{ functionCalls: [call("lookup", { q: "a" }, "1"), call("lookup", { q: "b" }, "2")] }, "ok"]);
    await runAgent({ kernel, system: "s", tools: [slow], input });
    expect(order).toEqual(["start:a", "start:b", "end:b", "end:a"]);
    expect(adapter.calls[1]?.parts.map((p) => (p.type === "functionResponse" ? p.id : ""))).toEqual(["1", "2"]);
  });

  it("stops with 'aborted' when the signal fires between turns and when a tool is running", async () => {
    const controller = new AbortController();
    const tool: AgentTool<{ q: string }> = { ...lookup, handler: async () => (controller.abort(), "x") };
    const { kernel, adapter } = setup([{ functionCalls: [call("lookup", { q: "a" })] }, "never"]);
    const result = await runAgent({ kernel, system: "s", tools: [tool], input, signal: controller.signal });
    expect(result.status).toBe("aborted");
    expect(adapter.calls).toHaveLength(1);

    const already = new AbortController();
    already.abort();
    expect((await runAgent({ kernel, system: "s", tools: [], input, signal: already.signal })).status).toBe("aborted");
  });

  it("is rejected offline, not queued, and reports the Kernel error", async () => {
    const { kernel, adapter } = setup(["x"], { online: false });
    const result = await runAgent({ kernel, system: "s", tools: [lookup], input });
    expect(result.status).toBe("failed");
    expect(result.error).toMatchObject({ name: "KernelError", code: "OFFLINE" });
    expect(adapter.calls).toHaveLength(0);
    expect(await kernel.queued()).toBe(0);
  });

  it("reports a model failure as 'failed' and keeps the steps so far", async () => {
    const adapter = createFakeAdapter((_r, n) => (n === 0 ? { functionCalls: [call("lookup", { q: "a" })] } : httpError(400)));
    const kernel = createKernel({ adapter, env: () => testEnv(), limits: { buckets: false, retry: false } });
    const result = await runAgent({ kernel, system: "s", tools: [lookup], input });
    expect(result.status).toBe("failed");
    expect(result.steps).toHaveLength(2);
  });

  it("rejects bad or duplicate tool names up front", async () => {
    const { kernel } = setup(["x"]);
    await expect(runAgent({ kernel, system: "s", tools: [{ ...lookup, name: "bad name!" }], input })).rejects.toThrow("Invalid tool name");
    await expect(runAgent({ kernel, system: "s", tools: [lookup, lookup], input })).rejects.toThrow("Duplicate tool name");
  });

  it("traces every model turn through the Kernel", async () => {
    const traces: string[] = [];
    const adapter = createFakeAdapter((_r, n) => (n === 0 ? { functionCalls: [call("lookup", { q: "a" })] } : "fin"));
    const kernel = createKernel({ adapter, env: () => testEnv(), onTrace: (t) => traces.push(`${t.kind}:${t.modelClass}`), limits: { buckets: false, retry: false } });
    await runAgent({ kernel, system: "s", tools: [lookup], input, kind: "research" });
    expect(traces).toEqual(["research:cloudTools", "research:cloudTools"]);
  });
});

describe("multi-step tool loops", () => {
  const add: AgentTool<{ a: number; b: number }> = { name: "add", description: "Add", parameters: z.object({ a: z.number(), b: z.number() }), handler: async ({ a, b }) => ({ sum: a + b }) };

  it("sends the thought signature back on the same call, and only on it, across three turns", async () => {
    const { kernel, adapter } = setup([
      { text: "", functionCalls: [{ ...call("lookup", { q: "a" }, "c1"), thoughtSignature: "sig-1" }, call("lookup", { q: "b" }, "c2")] },
      { functionCalls: [{ ...call("add", { a: 1, b: 2 }), thoughtSignature: "sig-2" }] },
      "All done.",
    ]);
    const result = await runAgent({ kernel, system: "s", tools: [lookup, add], input });
    expect(result.status).toBe("done");
    const third = adapter.calls[2]!;
    const modelTurns = third.history!.filter((t) => t.role === "model");
    expect(modelTurns).toHaveLength(2);
    expect(modelTurns[0]!.parts).toEqual([
      { type: "functionCall", name: "lookup", args: { q: "a" }, id: "c1", thoughtSignature: "sig-1" },
      { type: "functionCall", name: "lookup", args: { q: "b" }, id: "c2" },
    ]);
    expect(modelTurns[1]!.parts[0]).toMatchObject({ name: "add", thoughtSignature: "sig-2" });
    // Roles alternate user, model, user, model; the newest message is the tool response.
    expect(third.history!.map((t) => t.role)).toEqual(["user", "model", "user", "model"]);
    expect(third.parts).toEqual([{ type: "functionResponse", name: "add", response: { sum: 3 } }]);
    // Every call of the earlier turn is answered in one user turn.
    expect(third.history![2]!.parts.map((p) => p.type)).toEqual(["functionResponse", "functionResponse"]);
  });

  it("adds usage, thinking tokens and one trace per model turn, and links each tool step to its model step", async () => {
    const { kernel } = setup([
      { functionCalls: [call("add", { a: 1, b: 1 })], inTokens: 100, outTokens: 10, thoughtTokens: 30 },
      { text: "2", inTokens: 150, outTokens: 5, thoughtTokens: 4 },
    ]);
    const result = await runAgent({ kernel, system: "s", tools: [add], input });
    expect(result.usage).toEqual({ inTokens: 250, outTokens: 15, thoughtTokens: 34, modelCalls: 2, estimated: false });
    expect(result.traces).toHaveLength(2);
    expect(result.traces.every((t) => t.kind === "agent" && t.target === "cloud" && t.modelClass === "cloudTools")).toBe(true);
    const tool = result.steps.find((s) => s.type === "tool");
    expect(tool).toMatchObject({ modelIndex: 1, index: 2 });
  });

  it("marks usage as estimated when the SDK reported no counts", async () => {
    const { kernel } = setup([{ text: "hi" }]);
    expect((await runAgent({ kernel, system: "s", tools: [add], input })).usage.estimated).toBe(true);
  });

  it("lets the model correct a call that failed validation on the next turn", async () => {
    const { kernel, adapter } = setup([{ functionCalls: [call("add", { a: "x", b: 2 }, "c1")] }, { functionCalls: [call("add", { a: 1, b: 2 }, "c2")] }, "3"]);
    const result = await runAgent({ kernel, system: "s", tools: [add], input });
    expect(result.steps.filter((s) => s.type === "tool").map((s) => (s as { outcome: string }).outcome)).toEqual(["invalid-args", "ok"]);
    expect(JSON.stringify(adapter.calls[1]!.parts)).toContain("Invalid arguments");
    expect(result.text).toBe("3");
  });
});

describe("runAgent: streaming, live steps and proposals", () => {
  const propose: AgentTool<{ title: string }> = {
    name: "propose_note",
    description: "Propose a note",
    parameters: z.object({ title: z.string() }),
    handler: async ({ title }) => pauseFor({ kind: "note", title }),
  };

  it("streams each turn's text with its turn number", async () => {
    const { kernel } = setup([{ text: "Checking.", functionCalls: [call("lookup", { q: "x" })] }, "Final answer."]);
    const chunks: [string, number][] = [];
    const result = await runAgent({ kernel, system: "s", tools: [lookup], input, onText: (c, t) => chunks.push([c, t]) });
    expect(result.status).toBe("done");
    expect(chunks).toEqual([
      ["Checking.", 1],
      ["Final answer.", 2],
    ]);
  });

  it("says when a tool starts, before its result", async () => {
    const { kernel } = setup([{ functionCalls: [call("lookup", { q: "x" })] }, "ok"]);
    const events: string[] = [];
    await runAgent({ kernel, system: "s", tools: [lookup], input, onToolStart: (c) => events.push(`start:${c.name}`), onStep: (s) => events.push(s.type) });
    expect(events).toEqual(["model", "start:lookup", "tool", "model"]);
  });

  it("stops after a turn that proposed something and returns the proposal, without another model call", async () => {
    const { kernel, adapter } = setup([{ text: "Here is a draft.", functionCalls: [call("lookup", { q: "x" }), call("propose_note", { title: "Osmosis" })] }, "never"]);
    const result = await runAgent({ kernel, system: "s", tools: [lookup, propose], input });
    expect(result.status).toBe("awaiting");
    expect(result.text).toBe("Here is a draft.");
    expect(result.proposals).toEqual([{ kind: "note", title: "Osmosis" }]);
    expect(adapter.calls).toHaveLength(1);
    // Both calls of the turn ran; the proposal's step tells the model it is with the learner.
    const tools = result.steps.filter((s) => s.type === "tool");
    expect(tools.map((s) => (s as { outcome: string }).outcome)).toEqual(["ok", "ok"]);
    expect(JSON.stringify(tools[1])).toContain("approve");
  });

  it("starts from earlier turns of a saved conversation", async () => {
    const { kernel, adapter } = setup(["Yes."]);
    const history = [
      { role: "user" as const, parts: [{ type: "text" as const, text: "What is osmosis?" }] },
      { role: "model" as const, parts: [{ type: "text" as const, text: "Water moving across a membrane." }] },
    ];
    await runAgent({ kernel, system: "s", tools: [lookup], input, history });
    expect(adapter.calls[0]?.history?.map((t) => t.role)).toEqual(["user", "model"]);
    expect(adapter.calls[0]?.parts).toEqual(input);
  });

  it("on the last turn the limits allow, still runs a proposal (a final tool) but not other calls", async () => {
    let looked = false;
    const spy: AgentTool<{ q: string }> = { ...lookup, handler: async () => void (looked = true) };
    const finalPropose: AgentTool<{ title: string }> = { ...propose, final: true };
    const { kernel, adapter } = setup([{ functionCalls: [call("lookup", { q: "x" })] }, { functionCalls: [call("lookup", { q: "y" }), call("propose_note", { title: "Late" })] }, "never"]);
    const result = await runAgent({ kernel, system: "s", tools: [spy, finalPropose], input, limits: { maxSteps: 2 } });
    expect(result.status).toBe("awaiting");
    expect(result.proposals).toEqual([{ kind: "note", title: "Late" }]);
    expect(adapter.calls).toHaveLength(2);
    // The lookup of the first turn ran; the one asked for on the last turn did not.
    expect(looked).toBe(true);
    expect(result.steps.filter((s) => s.type === "tool").map((s) => (s as { call: { args: { q?: string } } }).call.args.q ?? "propose")).toEqual(["x", "propose"]);
  });

  it("at a limit with no final tool asked for, stops without running the calls", async () => {
    let ran = 0;
    const counting: AgentTool<{ q: string }> = { ...lookup, handler: async () => void (ran += 1) };
    const { kernel } = setup([{ functionCalls: [call("lookup", { q: "x" })] }]);
    const result = await runAgent({ kernel, system: "s", tools: [counting], input, limits: { maxSteps: 1 } });
    expect(result.status).toBe("max-steps");
    expect(ran).toBe(0);
  });

  it("returns no proposals when none were made", async () => {
    const { kernel } = setup(["plain"]);
    expect((await runAgent({ kernel, system: "s", tools: [], input })).proposals).toEqual([]);
  });
});

describe("toDeclaration", () => {
  it("describes optional and enum parameters as JSON schema", () => {
    const tool: AgentTool<{ unit: "a" | "b"; n?: number }> = {
      name: "t",
      description: "d",
      parameters: z.object({ unit: z.enum(["a", "b"]), n: z.number().optional() }),
      handler: async () => null,
    };
    const decl = toDeclaration(tool);
    expect(decl.parameters).toMatchObject({ properties: { unit: { enum: ["a", "b"] } }, required: ["unit"] });
  });
});
