import type { JobContext } from "@learning-os/jobs";
import type { Job, Passage } from "@learning-os/schema";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/data/db";
import { cpu } from "@/workers/cpu";

const runTask = vi.fn();
let kernelStub: unknown = null;
vi.mock("@/kernel/runtime", () => ({ runTask: (...a: unknown[]) => runTask(...a), trackedKernel: () => kernelStub, getRuntimeState: () => ({ device: "unsupported" }) }));

import { labelPassages, readCitations } from "./ask";
import { digest, fetchPage, ingest, splitMore, webSearch } from "./handlers";
import { createKernel } from "@learning-os/kernel";
import { createFakeAdapter, testEnv } from "@learning-os/kernel/testing";
import { NoRetryError } from "@learning-os/jobs";
import { normaliseUrl } from "./sources";

const passage = (id: string, sourceId: string, text: string): Passage => ({ id, sourceId, ord: 0, text, tokens: 10 });

function ctx(params: Record<string, unknown>, attempts = 1): JobContext & { children: unknown[] } {
  const children: unknown[] = [];
  return {
    children,
    job: { id: "j", kind: "source.ingest", params, state: "running", progress: { done: 0, total: 0, label: "" }, where: "device", attempts, createdAt: 1, updatedAt: 1 } as Job,
    signal: new AbortController().signal,
    report: () => {},
    checkpoint: async () => {},
    enqueueChild: async (c) => {
      children.push(c);
      return {} as Job;
    },
  };
}

beforeEach(async () => {
  runTask.mockReset();
  await Promise.all([db.sources.clear(), db.passages.clear(), db.sourceTexts.clear()]);
  await cpu("bm25Clear", undefined as never);
});

const words = (n: number, w = "alpha") => Array.from({ length: n }, (_, i) => `${w}${i}`).join(" ");
const addSource = (id: string, kind: "note" | "url" | "search" = "note") => db.sources.put({ id, kind, title: id, keyTerms: [], passageCount: 0, status: "pending", createdAt: 1, ...(kind === "url" ? { url: "https://example.org/a" } : {}) });

describe("citations", () => {
  const sent = labelPassages([passage("p-a", "s1", "Round robin gives each process a time slice."), passage("p-b", "s1", "FCFS runs in arrival order.")], new Map([["s1", { id: "s1", title: "OS notes" }]]));
  it("labels what is sent as P1, P2 for this turn", () => {
    expect(sent.map((s) => s.label)).toEqual(["P1", "P2"]);
  });
  it("counts every passage cited in one bracket, like [P1, P2]", () => {
    const r = readCitations("Round robin uses a time slice and FCFS runs in order of arrival [P1, P2].", sent);
    expect(r.citations.map((c) => c.label)).toEqual(["P1", "P2"]);
    expect(r.text).toBe("Round robin uses a time slice and FCFS runs in order of arrival [P1][P2].");
  });

  it("keeps citations of passages that were sent, with their source", () => {
    const r = readCitations("Round robin uses a time slice [P1]. FCFS is in order of arrival [P2].", sent);
    expect(r.citations.map((c) => [c.label, c.title])).toEqual([["P1", "OS notes"], ["P2", "OS notes"]]);
    expect(r.partlyUnverified).toBe(false);
  });
  it("drops a citation of something that was not sent and marks the answer partly unverified", () => {
    const r = readCitations("Round robin uses a time slice [P1]. Priority scheduling can starve jobs [P7].", sent);
    expect(r.citations.map((c) => c.label)).toEqual(["P1"]);
    expect(r.text).not.toContain("[P7]");
    expect(r.partlyUnverified).toBe(true);
  });
  it("marks an answer with claims and no citations as partly unverified", () => {
    expect(readCitations("Round robin gives each process a fixed slice of time.", sent).partlyUnverified).toBe(true);
  });
});

describe("addresses", () => {
  it("adds a scheme to a bare domain and refuses what is not a web address", () => {
    expect(normaliseUrl("www.example.com/x")).toBe("https://www.example.com/x");
    expect(normaliseUrl("example.com")).toBe("https://example.com/");
    expect(normaliseUrl("javascript:alert(1)")).toBeNull();
    expect(normaliseUrl("what is round robin")).toBeNull();
    expect(normaliseUrl("")).toBeNull();
  });
});

describe("ingest", () => {
  it("chunks the text, stores and indexes the passages, drops the raw text and queues a digest", async () => {
    await addSource("s1");
    await db.sourceTexts.put({ sourceId: "s1", text: `${words(150, "scheduling")}\n\n${words(150, "paging")}` });
    const c = ctx({ sourceId: "s1" });
    await ingest(c);
    const source = await db.sources.get("s1");
    expect(source).toMatchObject({ status: "ready" });
    expect(source!.passageCount).toBeGreaterThan(1);
    expect(await db.sourceTexts.get("s1")).toBeUndefined();
    expect(c.children).toHaveLength(1);
    const hits = await cpu("bm25Search", { query: "paging3", k: 3 });
    expect(hits[0]?.passage.sourceId).toBe("s1");
  });
  it("is safe to run twice: same passages, no duplicates", async () => {
    await addSource("s1");
    await db.sourceTexts.put({ sourceId: "s1", text: words(160) });
    await ingest(ctx({ sourceId: "s1" }));
    const first = await db.passages.count();
    await db.sourceTexts.put({ sourceId: "s1", text: words(160) });
    await ingest(ctx({ sourceId: "s1" }));
    expect(await db.passages.count()).toBe(first);
  });
  it("fails a source with no text rather than calling it ready", async () => {
    await addSource("s1");
    await expect(ingest(ctx({ sourceId: "s1" }))).rejects.toThrow(/no text/);
    expect((await db.sources.get("s1"))!.status).toBe("failed");
  });
});

describe("web import", () => {
  it("sets no output limit on web tasks, so the model's own thinking cannot use it up", async () => {
    await addSource("w1", "url");
    runTask.mockResolvedValue({ status: "done", text: `Page title\n${words(80)}`, trace: {} });
    await fetchPage(ctx({ sourceId: "w1", url: "https://example.org/a" }));
    expect(runTask.mock.calls[0]![0]).toMatchObject({ kind: "web.fetch", urlContext: true, queueIfOffline: false });
    expect(runTask.mock.calls[0]![0].maxOutputTokens).toBeUndefined();
  });
  it("keeps a page: title, text, and a source.ingest child", async () => {
    await addSource("w1", "url");
    runTask.mockResolvedValue({ status: "done", text: `Page title\n${words(80)}`, trace: {} });
    const c = ctx({ sourceId: "w1", url: "https://example.org/a" });
    await fetchPage(c);
    expect((await db.sources.get("w1"))!.title).toBe("Page title");
    expect((await db.sourceTexts.get("w1"))!.text).toContain("alpha0");
    expect(c.children).toHaveLength(1);
  });
  it("fails, and says so, when the page cannot be read or the answer is empty", async () => {
    await addSource("w1", "url");
    runTask.mockResolvedValue({ status: "done", text: "COULD NOT READ", trace: {} });
    await expect(fetchPage(ctx({ sourceId: "w1", url: "https://example.org/a" }))).rejects.toThrow(/could not be read/);
    expect((await db.sources.get("w1"))!.status).toBe("failed");
    runTask.mockResolvedValue({ status: "done", text: "", trace: {} });
    await expect(fetchPage(ctx({ sourceId: "w1", url: "https://example.org/a" }))).rejects.toThrow();
  });
  it("does not keep a refusal sentence as the page, and offers pasting the text", async () => {
    await addSource("w1", "url");
    runTask.mockResolvedValue({ status: "done", text: "I could not open the page at https://example.com/ because the browsing tool reported that it was not able to browse the URL, possibly because it is considered unsafe [1.1].", trace: {} });
    await expect(fetchPage(ctx({ sourceId: "w1", url: "https://example.com/" }))).rejects.toThrow(/Paste its text into a note/);
    expect((await db.sources.get("w1"))!.status).toBe("failed");
    expect(await db.sourceTexts.get("w1")).toBeUndefined();
  });
  it("does not retry a refused or blocked page: those failures are final", async () => {
    await addSource("w1", "url");
    runTask.mockResolvedValue({ status: "done", text: "COULD NOT READ", trace: {} });
    await expect(fetchPage(ctx({ sourceId: "w1", url: "https://example.org/a" }))).rejects.toBeInstanceOf(NoRetryError);
    runTask.mockRejectedValue(new Error("AI: Response error: Candidate was blocked due to RECITATION:"));
    await expect(fetchPage(ctx({ sourceId: "w1", url: "https://example.org/a" }))).rejects.toBeInstanceOf(NoRetryError);
    runTask.mockRejectedValue(new Error("HTTP status: 503"));
    await expect(fetchPage(ctx({ sourceId: "w1", url: "https://example.org/a" }))).rejects.not.toBeInstanceOf(NoRetryError);
  });
  it("asks for a digest in the model's own words, not the page's text word for word", async () => {
    await addSource("w1", "url");
    runTask.mockResolvedValue({ status: "done", text: `Page title
${words(80)}`, trace: {} });
    await fetchPage(ctx({ sourceId: "w1", url: "https://example.org/a" }));
    const text = runTask.mock.calls[0]![0].parts[0].text as string;
    expect(text).toMatch(/digest/);
    expect(text).not.toMatch(/reproduce/i);
  });
  it("reads a long page in parts: the first read lists the sections it left, which are read in groups", async () => {
    await addSource("w1", "url");
    const rest = Array.from({ length: 12 }, (_, i) => `Section ${i + 11}`);
    runTask
      .mockResolvedValueOnce({ status: "done", text: `Big page
## Intro
${words(60)}
MORE SECTIONS: ${rest.join(" | ")}`, trace: {} })
      .mockResolvedValueOnce({ status: "done", text: `## Section 11
${words(60, "beta")}`, trace: {} })
      .mockRejectedValueOnce(new Error("HTTP status: 503"));
    const result = await fetchPage(ctx({ sourceId: "w1", url: "https://example.org/a" }));
    expect(runTask).toHaveBeenCalledTimes(3);
    expect(runTask.mock.calls[1]![0].parts[0].text).toContain("Section 11 | Section 12");
    const stored = (await db.sourceTexts.get("w1"))!.text;
    expect(stored).toContain("alpha0");
    expect(stored).toContain("beta0");
    expect(stored).not.toContain("MORE SECTIONS");
    expect(stored).toContain("2 sections of the page could not be read: Section 21, Section 22.");
    expect(result).toBe("read in 2 parts");
  });
  it("asks once more when the digest is a one-paragraph summary, and keeps the fuller one", async () => {
    await addSource("w1", "url");
    runTask
      .mockResolvedValueOnce({ status: "done", text: `Page title\n${words(60)}`, trace: {} })
      .mockResolvedValueOnce({ status: "done", text: `## Part one\n${words(300, "gamma")}`, trace: {} });
    await fetchPage(ctx({ sourceId: "w1", url: "https://example.org/a" }));
    expect(runTask).toHaveBeenCalledTimes(2);
    expect(runTask.mock.calls[1]![0].parts[0].text).toContain("only 60 words");
    expect((await db.sourceTexts.get("w1"))!.text).toContain("gamma299");
    expect((await db.sources.get("w1"))!.title).toBe("Page title");
  });
  it("splits the list of sections left from a digest", () => {
    expect(splitMore("body\nMORE SECTIONS: A | B |  C ")).toEqual({ body: "body", more: ["A", "B", "C"] });
    expect(splitMore("just body")).toEqual({ body: "just body", more: [] });
  });
  it("saves a grounded search with its sources, and refuses an answer with no sources or no text", async () => {
    await addSource("q1", "search");
    runTask.mockResolvedValue({ status: "done", text: words(60), groundingSources: [{ uri: "https://example.org/x", title: "X" }, { uri: "javascript:alert(1)" }], trace: {} });
    await webSearch(ctx({ sourceId: "q1", query: "b-trees" }));
    expect((await db.sources.get("q1"))!.grounding).toEqual([{ uri: "https://example.org/x", title: "X" }]);

    runTask.mockResolvedValue({ status: "done", text: words(60), groundingSources: [], trace: {} });
    await expect(webSearch(ctx({ sourceId: "q1", query: "b-trees" }))).rejects.toThrow(/no sources/);
    runTask.mockResolvedValue({ status: "done", text: "", groundingSources: [{ uri: "https://example.org/x" }], trace: {} });
    await expect(webSearch(ctx({ sourceId: "q1", query: "b-trees" }))).rejects.toThrow(/no answer/);
  });
  it("fails the search with the model's own message when the call errors, and marks the source failed", async () => {
    await addSource("q1", "search");
    runTask.mockRejectedValue(new Error("The model returned no answer (MAX_TOKENS)."));
    await expect(webSearch(ctx({ sourceId: "q1", query: "b-trees" }))).rejects.toThrow(/no answer \(MAX_TOKENS\)/);
    expect((await db.sources.get("q1"))!.status).toBe("pending"); // it will try again: not "failed" yet
    await expect(webSearch(ctx({ sourceId: "q1", query: "b-trees" }, 3))).rejects.toThrow(/no answer \(MAX_TOKENS\)/);
    expect((await db.sources.get("q1"))!.status).toBe("failed");
    runTask.mockReset();
  });
  it("does not save a long answer that has no grounding metadata at all (MD-392)", async () => {
    await addSource("q1", "search");
    runTask.mockResolvedValue({ status: "done", text: words(60), trace: {} });
    await expect(webSearch(ctx({ sourceId: "q1", query: "b-trees" }))).rejects.toThrow(/no sources/);
    expect((await db.sourceTexts.get("q1"))?.text).toBeUndefined();
    expect((await db.sources.get("q1"))!.status).toBe("failed");
  });
});

describe("source digest without a device model (MD-490)", () => {
  it("runs in the cloud as background work and says so; offline with no model it is skipped", async () => {
    await db.sources.put({ id: "d1", kind: "note", title: "Biology", keyTerms: [], passageCount: 1, status: "ready", createdAt: 1 });
    await db.passages.put({ id: "d1-0", sourceId: "d1", ord: 0, text: "Osmosis is the movement of water across a membrane.", tokens: 12 });
    const adapter = createFakeAdapter(() => JSON.stringify({ digest: "Notes on osmosis for a biology student.", keyTerms: ["osmosis", "membrane"] }));
    let online = true;
    kernelStub = createKernel({ adapter, env: () => testEnv({ device: "unavailable", online }), limits: { buckets: false, retry: false } });
    expect(await digest(ctx({ sourceId: "d1" }))).toBe("Summarised in the cloud");
    expect(adapter.calls[0]).toMatchObject({ mode: "ONLY_IN_CLOUD" });
    expect(await db.sources.get("d1")).toMatchObject({ digest: "Notes on osmosis for a biology student.", keyTerms: ["osmosis", "membrane"] });
    online = false;
    expect(await digest(ctx({ sourceId: "d1" }))).toBe("skipped");
    expect(adapter.calls).toHaveLength(1);
    kernelStub = null;
  });
});
