import { describe, expect, it } from "vitest";
import { createKernel, deriveNeeds, estimateTokens, memoryQueue, type JobQueue, type QueuedJob, type Task } from "./index";
import { createFakeAdapter, testEnv } from "./testing";

const text = [{ type: "text" as const, text: "hello" }];

describe("deriveNeeds", () => {
  const cases: [string, Partial<Task>, string[]][] = [
    ["a PDF part needs pdf", { parts: [{ type: "file", mimeType: "application/pdf", base64: "AAAA" }] }, ["pdf"]],
    ["an audio part needs audio", { parts: [{ type: "file", mimeType: "audio/mpeg", base64: "AAAA" }] }, ["audio"]],
    ["history needs chat", { history: [{ role: "user", parts: text }] }, ["chat"]],
    ["an empty history needs nothing", { history: [] }, []],
    ["function declarations need function calling", { functions: [{ name: "f", description: "d", parameters: {} }] }, ["tools.functions"]],
    ["code execution needs the code tool", { codeExecution: true }, ["tools.code"]],
    ["search grounding needs the search tool", { searchGrounding: true }, ["tools.search"]],
    ["a function response in the message needs function calling", { parts: [{ type: "functionResponse", name: "f", response: {} }] }, ["tools.functions"]],
    ["explicit needs are kept and not duplicated", { needs: ["pdf", "deep"], parts: [{ type: "file", mimeType: "application/pdf", base64: "A" }] }, ["pdf", "deep"]],
  ];
  it.each(cases)("%s", (_name, over, expected) => {
    expect(deriveNeeds({ kind: "explain", parts: text, ...over }).sort()).toEqual([...expected].sort());
  });
});

describe("kernel routing from content", () => {
  it("sends a PDF to the cloud even when the caller declares nothing and a device model is ready", async () => {
    const adapter = createFakeAdapter(() => "ok");
    const kernel = createKernel({ adapter, env: () => testEnv(), limits: { buckets: false, retry: false } });
    await kernel.run({ kind: "pack.outline", parts: [{ type: "file", mimeType: "application/pdf", base64: "AAAA" }] });
    expect(adapter.calls[0]).toMatchObject({ mode: "ONLY_IN_CLOUD", modelClass: "cloudSmart" });
  });

  it("passes history, functions and tool switches to the adapter and returns calls, sources and tokens", async () => {
    const adapter = createFakeAdapter(() => ({
      text: "",
      inTokens: 10,
      outTokens: 3,
      thoughtTokens: 2,
      totalTokens: 15,
      functionCalls: [{ name: "f", args: { a: 1 } }],
      groundingSources: [{ uri: "https://example.org", title: "Example" }],
      codeExecutions: [{ code: "print(1)", output: "1", outcome: "ok" }],
    }));
    const kernel = createKernel({ adapter, env: () => testEnv(), limits: { buckets: false, retry: false } });
    const result = await kernel.run({
      kind: "research",
      parts: text,
      history: [{ role: "user", parts: text }],
      functions: [{ name: "f", description: "d", parameters: { type: "object" } }],
      codeExecution: true,
      searchGrounding: true,
      needs: ["deep"],
    });
    expect(adapter.calls[0]).toMatchObject({ modelClass: "cloudDeep", codeExecution: true, searchGrounding: true });
    expect(adapter.calls[0]?.history).toHaveLength(1);
    expect(adapter.calls[0]?.functions?.[0]?.name).toBe("f");
    expect(result).toMatchObject({
      status: "done",
      functionCalls: [{ name: "f" }],
      groundingSources: [{ uri: "https://example.org" }],
      codeExecutions: [{ outcome: "ok" }],
      usage: { inTokens: 10, outTokens: 3, thoughtTokens: 2, totalTokens: 15 },
    });
  });

  it("estimates PDF and audio parts by size and counts history", () => {
    const pdf = estimateTokens([{ type: "file", mimeType: "application/pdf", base64: "A".repeat(40_000) }]);
    const audio = estimateTokens([{ type: "file", mimeType: "audio/mpeg", base64: "A".repeat(40_000) }]);
    expect(pdf).toBeGreaterThan(audio);
    expect(estimateTokens(text, "", [{ role: "user", parts: text }])).toBeGreaterThan(estimateTokens(text));
  });
});

describe("drain", () => {
  it("does not run a job that was cancelled while an earlier job was running", async () => {
    let online = false;
    let kernelRef: ReturnType<typeof createKernel> | undefined;
    const ids = ["a", "b", "c"];
    const ran: string[] = [];
    const adapter = createFakeAdapter(async (req) => {
      const label = (req.parts[0] as { text: string }).text;
      ran.push(label);
      // While "a" runs, "b" is cancelled.
      if (label === "a") await kernelRef?.cancel("job-b");
      return "ok";
    });
    let n = 0;
    const kernel = createKernel({ adapter, env: () => testEnv({ online }), newId: () => (n < 3 ? `job-${ids[n++]}` : `x${n++}`), limits: { buckets: false, retry: false } });
    kernelRef = kernel;
    for (const label of ["a", "b", "c"]) await kernel.run({ kind: "research", needs: ["pdf"], parts: [{ type: "text", text: label }] });
    expect(await kernel.queued()).toBe(3);
    online = true;
    expect(await kernel.drain()).toBe(2);
    expect(ran).toEqual(["a", "c"]);
    expect(await kernel.queued()).toBe(0);
  });

  it("cancel reports whether the job was queued", async () => {
    const adapter = createFakeAdapter(() => "ok");
    const kernel = createKernel({ adapter, env: () => testEnv({ online: false }), newId: () => "j1" });
    await kernel.run({ kind: "research", needs: ["pdf"], parts: text });
    expect(await kernel.cancel("nope")).toBe(false);
    expect(await kernel.cancel("j1")).toBe(true);
    expect(await kernel.cancel("j1")).toBe(false);
  });

  it("shares one pass between overlapping drains so no job runs twice", async () => {
    let online = false;
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const adapter = createFakeAdapter(async () => {
      await gate;
      return "ok";
    });
    const kernel = createKernel({ adapter, env: () => testEnv({ online }), limits: { buckets: false, retry: false } });
    await kernel.run({ kind: "research", needs: ["pdf"], parts: text });
    online = true;
    const first = kernel.drain();
    const second = kernel.drain();
    release();
    expect(await Promise.all([first, second])).toEqual([1, 1]);
    expect(adapter.calls).toHaveLength(1);
  });

  it("keeps a failing job queued for another try and still runs the others", async () => {
    let online = false;
    const adapter = createFakeAdapter((req) => (JSON.stringify(req.parts).includes("bad") ? new Error("boom") : "ok"));
    const kernel = createKernel({ adapter, env: () => testEnv({ online }), limits: { buckets: false, retry: false } });
    await kernel.run({ kind: "research", needs: ["pdf"], parts: [{ type: "text", text: "bad" }] });
    await kernel.run({ kind: "research", needs: ["pdf"], parts: text });
    online = true;
    expect(await kernel.drain()).toBe(1);
    expect(await kernel.queued()).toBe(1);
  });
});

describe("memoryQueue", () => {
  it("adds, lists and removes", async () => {
    const queue: JobQueue = memoryQueue();
    const job: QueuedJob = { id: "1", task: { kind: "explain", parts: text }, queuedAt: 0 };
    await queue.add(job);
    expect(await queue.all()).toEqual([job]);
    await queue.remove("1");
    expect(await queue.all()).toEqual([]);
  });
});
