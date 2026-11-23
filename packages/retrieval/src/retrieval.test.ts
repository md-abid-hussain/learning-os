import { describe, expect, it } from "vitest";
import { createRerankRetriever, createWholeContextRetriever } from "./index";
import { createFakeRetriever, failingReranker, fakePassage, reverseReranker } from "./testing";

const corpus = [
  fakePassage("os", 0, "A process is a program in execution with its own address space."),
  fakePassage("os", 1, "A thread shares the address space of its process."),
  fakePassage("os", 2, "Deadlock needs mutual exclusion, hold and wait, no preemption and circular wait."),
  fakePassage("net", 0, "TCP congestion control uses slow start and additive increase."),
];

describe("the fake BM25 retriever", () => {
  it("finds the best passage, respects scope and k, and replaces on re-index", async () => {
    const r = createFakeRetriever(corpus);
    const hits = await r.search("deadlock circular wait", { k: 3 });
    expect(hits[0]!.passage.id).toBe("os-2");
    expect((await r.search("address space", { k: 1 })).length).toBe(1);
    expect((await r.search("congestion", { k: 3, scope: { sourceIds: ["os"] } })).length).toBe(0);
    expect((await r.search("congestion", { k: 3, scope: { sourceIds: ["net"] } }))[0]!.passage.id).toBe("net-0");
    expect(await r.search("anything", { k: 3, scope: { sourceIds: [] } })).toEqual([]);
    await r.index([fakePassage("os", 2, "Semaphores count permits.")]);
    expect((await r.search("semaphores", { k: 1 }))[0]!.passage.id).toBe("os-2");
    expect(r.size()).toBe(4);
    await r.remove(["os-2"]);
    expect(r.size()).toBe(3);
  });

  it("stops when aborted", async () => {
    const c = new AbortController();
    c.abort();
    await expect(createFakeRetriever(corpus).search("x", { k: 1, signal: c.signal })).rejects.toThrow();
  });
});

describe("rerank composition", () => {
  it("uses the reranker's order for the candidates", async () => {
    const base = createFakeRetriever(corpus);
    const plain = (await base.search("address space process", { k: 3 })).map((h) => h.passage.id);
    const reranked = (await createRerankRetriever(base, reverseReranker, 3).search("address space process", { k: 3 })).map((h) => h.passage.id);
    expect(reranked).toEqual([...plain].reverse());
  });

  it("keeps the BM25 order when the rerank fails, and ignores passages it invented", async () => {
    const base = createFakeRetriever(corpus);
    const plain = (await base.search("address space process", { k: 3 })).map((h) => h.passage.id);
    expect((await createRerankRetriever(base, failingReranker).search("address space process", { k: 3 })).map((h) => h.passage.id)).toEqual(plain);
    const inventing = createRerankRetriever(base, async () => [{ passage: fakePassage("zz", 9, "invented"), score: 1 }]);
    expect((await inventing.search("address space process", { k: 3 })).map((h) => h.passage.id)).toEqual(plain);
  });
});

describe("whole-context retrieval", () => {
  it("returns every passage of the scope in reading order, up to a token cap", async () => {
    const w = createWholeContextRetriever();
    await w.index([corpus[3]!, corpus[1]!, corpus[0]!, corpus[2]!]);
    expect(w.all({ sourceIds: ["os"] }, 10_000).passages.map((p) => p.id)).toEqual(["os-0", "os-1", "os-2"]);
    const cap = corpus[0]!.tokens + corpus[1]!.tokens;
    expect(w.all({ sourceIds: ["os"] }, cap)).toMatchObject({ truncated: true, tokens: cap });
    expect(w.all(undefined, 10_000).passages).toHaveLength(4);
    expect((await w.search("ignored", { k: 2, scope: { sourceIds: ["os"] } })).map((h) => h.passage.id)).toEqual(["os-0", "os-1"]);
  });
});
