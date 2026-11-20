import { describe, expect, it } from "vitest";
import { z } from "zod";
import { MAX_TOOL_RESULT_CHARS, createKernel, runAgent, toDeclaration, type AgentStep, type AgentTool } from "./index";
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
    expect(result.usage).toEqual({ inTokens: 600, outTokens: 500, modelCalls: 1 });
  });

  it("honours at most maxToolCallsPerStep calls in a turn and refuses the rest", async () => {
    let ran = 0;
    const tool: AgentTool<{ q: string }> = { ...lookup, handler: async () => void (ran += 1) };
    const { kernel } = setup([{ functionCalls: [1, 2, 3].map((n) => call("lookup", { q: String(n) })) }, "ok"]);
    const result = await runAgent({ kernel, system: "s", tools: [tool], input, limits: { maxToolCallsPerStep: 2 } });
    expect(ran).toBe(2);
    expect(result.steps.filter((s) => s.type === "tool").map((s) => (s as { outcome: string }).outcome)).toEqual(["ok", "ok", "refused"]);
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
