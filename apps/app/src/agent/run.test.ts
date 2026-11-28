import { createKernel, type GenerateRequest } from "@learning-os/kernel";
import { createFakeAdapter, testEnv, type FakeReply } from "@learning-os/kernel/testing";
import type { Pack } from "@learning-os/schema";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/data/db";
import { cpu } from "@/workers/cpu";

const runTask = vi.fn();
vi.mock("@/kernel/runtime", () => ({ runTask: (...a: unknown[]) => runTask(...a), trackedKernel: () => null, getRuntimeState: () => ({ device: "unsupported", online: true }) }));

import { historyTurns, runStudyAgent, type LiveEvent } from "./run";

const call = (name: string, args: Record<string, unknown> = {}) => ({ name, args });

function kernelWith(replies: FakeReply[] | ((req: GenerateRequest, n: number) => FakeReply)) {
  const adapter = createFakeAdapter(typeof replies === "function" ? replies : (_req, n) => replies[Math.min(n, replies.length - 1)] ?? "");
  return { adapter, kernel: createKernel({ adapter, env: () => testEnv({ device: "unavailable" }), limits: { buckets: false, retry: false } }) };
}

const pack: Pack = {
  schemaVersion: 1,
  id: "qa-1",
  title: "Testing basics",
  subjectProfile: "general",
  level: "intro",
  language: "en",
  concepts: [{ id: "bb", title: "Black-box testing", summary: "Testing behaviour without looking at the code.", prerequisites: [], explanations: { simple: "s", standard: "Black-box testing checks inputs against expected outputs.", deep: "d" }, sourceRefs: [] }],
  questions: [],
  workedExamples: [],
  diagrams: [],
} as unknown as Pack;

beforeEach(async () => {
  runTask.mockReset();
  await Promise.all([db.courses.clear(), db.packs.clear(), db.sources.clear(), db.passages.clear()]);
  await cpu("bm25Clear", undefined as never);
});

describe("runStudyAgent", () => {
  it("searches the learner's material, cites it, and reports its steps", async () => {
    await db.courses.put({ id: "c-qa", title: "QA", tone: "cloud", unitIndex: 1, unitCount: 1, unitTitle: "Testing basics", cardsDue: 0, weakConcepts: [], updatedAt: 1 });
    await db.packs.put({ id: "qa-1", courseId: "c-qa", unitIndex: 1, title: "Testing basics", pack, updatedAt: 1 });
    const { kernel, adapter } = kernelWith([{ functionCalls: [call("search_library", { query: "black-box testing" })] }, "Black-box testing checks behaviour from outside [P1]. Also [P7]."]);
    const events: LiveEvent[] = [];
    const answer = await runStudyAgent({ question: "What is black-box testing?", surface: "library", scope: { web: "auto" }, kernel, onEvent: (e) => events.push(e) });

    expect(answer.status).toBe("done");
    expect(answer.text).toBe("Black-box testing checks behaviour from outside [P1]. Also.");
    expect(answer.refs).toEqual([expect.objectContaining({ label: "P1", sourceId: "qa-1" })]);
    expect(answer.steps).toEqual([{ tool: "search_library", label: "Searched your library for “black-box testing”: 2 passages", outcome: "ok" }]);
    expect(events.map((e) => e.type)).toEqual(["text", "step-start", "step-done", "text"]);
    // The tool result went back to the model with labels to cite.
    expect(JSON.stringify(adapter.calls[1]!.parts)).toContain('"label":"P1"');
    // The agent turn is the smart (tools) model in the cloud, with today's date in its instructions.
    expect(adapter.calls[0]).toMatchObject({ mode: "ONLY_IN_CLOUD", modelClass: "cloudTools" });
    expect(adapter.calls[0]!.system).toContain(new Date().toDateString());
  });

  it("gives the Tutor's agent the course outline, and turns a general-knowledge mark into a flag (MD-511)", async () => {
    const { kernel, adapter } = kernelWith(["[GENERAL]\nThe course covers how to plan testing: the testing pyramid first."]);
    const events: LiveEvent[] = [];
    const answer = await runStudyAgent({
      question: "so what this course is about?",
      surface: "tutor",
      scope: { courseId: "c-qa", web: "off" },
      kernel,
      courseTitle: "QA",
      outline: "Course: QA (1 unit).\n1. Testing basics: Black-box testing",
      onEvent: (e) => events.push(e),
    });
    expect(adapter.calls[0]!.system).toContain("COURSE OUTLINE\nCourse: QA (1 unit).\n1. Testing basics: Black-box testing");
    expect(adapter.calls[0]!.system).toContain("answer from the COURSE OUTLINE below");
    expect(answer).toMatchObject({ status: "done", general: true, text: "The course covers how to plan testing: the testing pyramid first." });
    expect(events.some((e) => e.type === "text" && e.text.includes("[GENERAL]"))).toBe(false);
    // Without an outline, the line about it is left out.
    const plain = kernelWith(["Plain answer."]);
    const second = await runStudyAgent({ question: "hi", surface: "library", scope: { web: "off" }, kernel: plain.kernel });
    expect(plain.adapter.calls[0]!.system).not.toContain("COURSE OUTLINE");
    expect(second.general).toBe(false);
  });

  it("stops at a proposal and returns it as a card", async () => {
    const { kernel, adapter } = kernelWith([{ text: "Here is a draft.", functionCalls: [call("propose_note", { title: "CPU scheduling", markdown: "Round robin gives each process a slice." })] }, "never"]);
    const answer = await runStudyAgent({ question: "make me a note on CPU scheduling", surface: "notes", scope: { web: "off" }, kernel });
    expect(answer.status).toBe("awaiting");
    expect(answer.proposals).toEqual([expect.objectContaining({ kind: "note", title: "CPU scheduling", outcome: "pending" })]);
    expect(adapter.calls).toHaveLength(1);
  });

  it("searches the web in its own Kernel call, labels pages W#, and keeps Google's Search suggestions", async () => {
    runTask.mockResolvedValue({ status: "done", text: "UE 5.8 adds MegaLights.", groundingSources: [{ uri: "https://dev.epicgames.com/ue58", title: "UE 5.8 notes" }], searchEntryPoint: "<div>suggestions</div>", trace: {}, usage: {} });
    const { kernel } = kernelWith([{ functionCalls: [call("web_search", { query: "Unreal Engine 5.8 new features" })] }, "5.8 adds MegaLights [W1]."]);
    const answer = await runStudyAgent({ question: "What is new in UE 5.8?", surface: "library", scope: { web: "auto" }, kernel });
    expect(runTask).toHaveBeenCalledWith(expect.objectContaining({ kind: "web.search", searchGrounding: true, cloudTier: "fast", queueIfOffline: false }));
    expect(answer.refs).toEqual([expect.objectContaining({ label: "W1", url: "https://dev.epicgames.com/ue58" })]);
    expect(answer.searchEntry).toBe("<div>suggestions</div>");
    expect(answer.steps[0]?.label).toBe("Searched the web for “Unreal Engine 5.8 new features”: 1 page");
  });

  it("keeps the pages it read with a proposal, even when the run wrote no text to cite them", async () => {
    runTask.mockResolvedValue({ status: "done", text: "UE 5.8 basics.", groundingSources: [{ uri: "https://dev.epicgames.com/a", title: "Docs" }, { uri: "https://unrealengine.com/b", title: "Blog" }], trace: {}, usage: {} });
    const { kernel } = kernelWith([
      { functionCalls: [call("web_search", { query: "UE 5.8 course" })] },
      { functionCalls: [call("propose_course", { title: "UE 5.8", goal: "make a game", level: "beginner", units: [{ title: "Editor", topics: ["Viewport"] }] })] },
    ]);
    const answer = await runStudyAgent({ question: "I want to build a game in UE 5.8", surface: "course", scope: { web: "auto" }, kernel });
    expect(answer.status).toBe("awaiting");
    expect(answer.text).toBe("");
    expect(answer.refs.map((r) => r.url)).toEqual(["https://dev.epicgames.com/a", "https://unrealengine.com/b"]);
  });

  it("hands a card that does not fit its schema back to the model instead of dropping it", async () => {
    const { kernel, adapter } = kernelWith([{ functionCalls: [call("propose_source", { title: "Long", url: `https://example.org/${"a b".repeat(600)}` })] }, "Sorry, try a shorter link."]);
    const answer = await runStudyAgent({ question: "add this", surface: "library", scope: { web: "off" }, kernel });
    expect(answer.status).toBe("done");
    expect(answer.proposals).toEqual([]);
    expect(JSON.stringify(adapter.calls[1]!.parts)).toContain("could not be made");
  });

  it("gives a refused call its own line in the live steps", async () => {
    const { kernel } = kernelWith([{ functionCalls: [call("delete_everything")] }, "ok"]);
    const events: LiveEvent[] = [];
    await runStudyAgent({ question: "q", surface: "library", scope: { web: "off" }, kernel, onEvent: (e) => events.push(e) });
    const steps = events.filter((e) => e.type !== "text");
    expect(steps.map((e) => e.type)).toEqual(["step-start", "step-done"]);
    expect(steps[0]!.type === "step-start" && steps[1]!.type === "step-done" && steps[0]!.key === steps[1]!.key).toBe(true);
  });

  it("does not repeat a web search on another model after a quota error", async () => {
    runTask.mockRejectedValue(Object.assign(new Error("RESOURCE_EXHAUSTED: quota"), { status: 429 }));
    const { kernel } = kernelWith([{ functionCalls: [call("web_search", { query: "x" })] }, "ok"]);
    await runStudyAgent({ question: "q", surface: "library", scope: { web: "auto" }, kernel });
    expect(runTask).toHaveBeenCalledTimes(1);
  });

  it("carries on when a page cannot be read, with the failed step shown", async () => {
    runTask.mockResolvedValue({ status: "done", text: "COULD NOT READ", trace: {}, usage: {} });
    const { kernel, adapter } = kernelWith([{ functionCalls: [call("read_url", { url: "https://example.org/private" })] }, "I could not open that page; here is what I know."]);
    const answer = await runStudyAgent({ question: "summarise https://example.org/private", surface: "library", scope: { web: "auto" }, kernel });
    expect(answer.status).toBe("done");
    expect(answer.steps[0]).toMatchObject({ tool: "read_url", outcome: "error" });
    expect(JSON.stringify(adapter.calls[1]!.parts)).toContain("could not be read");
  });

  it("asks the tools model once more when the fast model refuses the search tool", async () => {
    runTask.mockRejectedValueOnce(Object.assign(new Error("Search grounding is not supported for this model"), { status: 400 })).mockResolvedValueOnce({ status: "done", text: "found", groundingSources: [], trace: {}, usage: {} });
    const { kernel } = kernelWith([{ functionCalls: [call("web_search", { query: "x" })] }, "ok"]);
    await runStudyAgent({ question: "q", surface: "library", scope: { web: "auto" }, kernel });
    expect(runTask).toHaveBeenCalledTimes(2);
    expect(runTask.mock.calls[0]![0]).toMatchObject({ cloudTier: "fast" });
    expect(runTask.mock.calls[1]![0].cloudTier).toBeUndefined();
  });

  it("tells the model about bad arguments and lets it go on", async () => {
    const { kernel, adapter } = kernelWith([{ functionCalls: [call("search_library", {})] }, "Answer anyway."]);
    const answer = await runStudyAgent({ question: "q", surface: "library", scope: { web: "off" }, kernel });
    expect(answer).toMatchObject({ status: "done", text: "Answer anyway." });
    expect(answer.steps[0]).toMatchObject({ tool: "search_library", outcome: "error" });
    expect(JSON.stringify(adapter.calls[1]!.parts)).toContain("Invalid arguments");
  });

  it("stops when the learner presses Stop mid-run", async () => {
    const stop = new AbortController();
    runTask.mockImplementation(async () => {
      stop.abort();
      throw Object.assign(new Error("aborted"), { name: "AbortError" });
    });
    const { kernel } = kernelWith([{ functionCalls: [call("web_search", { query: "x" })] }, "never"]);
    const answer = await runStudyAgent({ question: "q", surface: "library", scope: { web: "auto" }, kernel, signal: stop.signal });
    expect(answer.status).toBe("stopped");
  });

  it("offers no web tools when the web is off", async () => {
    const { kernel, adapter } = kernelWith(["ok"]);
    await runStudyAgent({ question: "q", surface: "tutor", scope: { web: "off" }, kernel });
    const names = adapter.calls[0]!.functions!.map((f) => f.name);
    expect(names).not.toContain("web_search");
    expect(names).not.toContain("read_url");
    expect(names).toContain("search_library");
  });

  it("refuses to open a route the app does not have, or a unit that is not built", async () => {
    const { kernel, adapter } = kernelWith([{ functionCalls: [call("open", { route: "/admin", label: "x" }), call("open", { route: "/study/nope/practice", label: "Unit 2 practice" })] }, "Sorry."]);
    const answer = await runStudyAgent({ question: "quiz me on unit 2", surface: "omnibar", scope: { web: "off" }, kernel });
    expect(answer.opens).toEqual([]);
    expect(JSON.stringify(adapter.calls[1]!.parts)).toContain("not built yet");
  });

  it("opens a built unit's practice", async () => {
    await db.packs.put({ id: "qa-1", courseId: "c-qa", unitIndex: 1, title: "Testing basics", pack, updatedAt: 1 });
    const { kernel } = kernelWith([{ functionCalls: [call("open", { route: "/study/qa-1/practice", label: "Unit 1 practice" })] }, ""]);
    const answer = await runStudyAgent({ question: "quiz me on unit 1", surface: "omnibar", scope: { web: "off" }, kernel });
    expect(answer.opens).toEqual([{ route: "/study/qa-1/practice", label: "Unit 1 practice" }]);
  });

  it("comes back failed, not thrown, when the cloud fails", async () => {
    const { kernel } = kernelWith(() => new Error("network down"));
    const answer = await runStudyAgent({ question: "q", surface: "library", scope: { web: "auto" }, kernel });
    expect(answer.status).toBe("failed");
  });
});

describe("historyTurns", () => {
  it("starts with the learner, alternates, and ends with the model", () => {
    const turns = historyTurns([
      { role: "tutor", text: "Welcome" },
      { role: "user", text: "a" },
      { role: "user", text: "b" },
      { role: "tutor", text: "c" },
      { role: "user", text: "d" },
    ]);
    expect(turns.map((t) => [t.role, t.parts.length])).toEqual([
      ["user", 2],
      ["model", 1],
    ]);
  });
});
