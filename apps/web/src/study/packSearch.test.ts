import { createKernel } from "@learning-os/kernel";
import { PackSchema, type Question } from "@learning-os/schema";
import { describe, expect, it } from "vitest";
import { createFakeAdapter, testEnv } from "../../../../packages/kernel/src/testing";
import sample from "@/packs/samples/sample-math-8.json";
import { chooseQuestionPassages, getPackIndex, packDocs, searchPack } from "./packSearch";

const pack = PackSchema.parse(sample);
const kernelWith = (reply: string, env: Parameters<typeof testEnv>[0] = {}, source: "device" | "cloud" = "device") => {
  const adapter = createFakeAdapter(() => reply, source);
  return { adapter, kernel: createKernel({ adapter, env: () => testEnv(env), limits: { buckets: false, retry: false } }) };
};

describe("packDocs", () => {
  it("covers concepts, passages and questions with unique ids, and indexes a stem but never an answer key", () => {
    const docs = packDocs(pack);
    const kinds = new Set(docs.map((d) => d.kind));
    expect(kinds.has("concept") && kinds.has("passage") && kinds.has("question")).toBe(true);
    expect(new Set(docs.map((d) => d.id)).size).toBe(docs.length);
    const numeric = pack.questions.find((q) => q.type === "numeric") as Question;
    expect(docs.find((d) => d.id === `q:${numeric.id}`)!.text).toBe(numeric.stem);
  });
  it("reuses one index for an unchanged pack and builds a new one for a changed pack", () => {
    expect(getPackIndex(pack)).toBe(getPackIndex(structuredClone(pack)));
    const changed = structuredClone(pack);
    changed.concepts[0]!.summary += " extra";
    expect(getPackIndex(changed)).not.toBe(getPackIndex(pack));
  });
});

describe("searchPack", () => {
  it("answers with no model, in search order", async () => {
    const out = await searchPack(pack, "balance both sides of an equation", { limit: 3 });
    expect(out.rankedBy).toBe("search");
    expect(out.hits.length).toBeGreaterThan(0);
    expect(out.hits.length).toBeLessThanOrEqual(3);
    for (let i = 1; i < out.hits.length; i += 1) expect(out.hits[i - 1]!.score).toBeGreaterThanOrEqual(out.hits[i]!.score);
  });
  it("filters by kind", async () => {
    const out = await searchPack(pack, "equation", { limit: 5, kinds: ["concept"] });
    expect(out.hits.length).toBeGreaterThan(0);
    expect(out.hits.every((h) => h.doc.kind === "concept")).toBe(true);
  });
  it("lets the device model re-order the short list, and every hit is still one search found", async () => {
    const plain = await searchPack(pack, "equation", { limit: 3 });
    const { kernel, adapter } = kernelWith("[2,1]");
    const out = await searchPack(pack, "equation", { limit: 3, kernel });
    expect(out.rankedBy).toBe("device");
    expect(adapter.calls).toHaveLength(1);
    expect(out.hits[0]!.doc.id).toBe(plain.hits[1]!.doc.id);
    const found = new Set((await searchPack(pack, "equation", { limit: 50 })).hits.map((h) => h.doc.id));
    expect(out.hits.every((h) => found.has(h.doc.id))).toBe(true);
  });
  it("never sends a device-built pack to the cloud", async () => {
    const { kernel, adapter } = kernelWith("[2,1]", { device: "unavailable" }, "cloud");
    const out = await searchPack({ ...pack, builtOn: "device" }, "equation", { kernel });
    expect(out.rankedBy).toBe("search");
    expect(adapter.calls).toHaveLength(0);
  });
  it("uses the cloud only when the device cannot", async () => {
    const { kernel } = kernelWith("[2,1]", { device: "unavailable" }, "cloud");
    expect((await searchPack(pack, "equation", { kernel })).rankedBy).toBe("cloud");
  });
});

describe("chooseQuestionPassages", () => {
  const question = pack.questions.find((q) => q.type === "numeric") as Question;
  const tied = { stem: "variable letter number", conceptIds: question.conceptIds };
  it("returns every passage of the concepts when there is no model", async () => {
    const out = await chooseQuestionPassages(null, pack, question);
    expect(out.length).toBeGreaterThan(1);
    expect(out.every((p) => p.rankedBy === undefined)).toBe(true);
  });
  it("hands on one marked passage when the model settles a close call", async () => {
    const { kernel, adapter } = kernelWith("[2,1]");
    const out = await chooseQuestionPassages(kernel, pack, tied);
    // Either the top two were close (the model chose, one passage comes back, marked) or they were not (no model call).
    if (adapter.calls.length > 0) {
      expect(out).toHaveLength(1);
      expect(out[0]!.rankedBy).toBe("device");
    } else {
      expect(out.length).toBeGreaterThan(1);
    }
  });
  it("leaves the passages alone when the model cannot answer", async () => {
    const { kernel } = kernelWith("no idea");
    const out = await chooseQuestionPassages(kernel, pack, tied);
    expect(out.every((p) => p.rankedBy === undefined)).toBe(true);
  });
});
