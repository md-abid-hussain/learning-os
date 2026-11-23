import { createKernel } from "@learning-os/kernel";
import { describe, expect, it } from "vitest";
import { createFakeAdapter, testEnv } from "../../../../packages/kernel/src/testing";
import { searchConcepts, searchConceptsLocal } from "./conceptSearch";
import type { CatalogPack } from "./intents";

const pack = (packId: string, titles: [string, string][], over: Partial<CatalogPack> = {}): CatalogPack => ({
  packId,
  title: `Pack ${packId}`,
  base: `/w/w1/packs/${packId}`,
  concepts: titles.map(([title, summary], i) => ({ id: `${packId}-c${i}`, title, level: 0 as const, summary })),
  weak: [],
  due: 0,
  continueId: `${packId}-c0`,
  started: false,
  ...over,
});
const catalog = [
  pack("bio", [
    ["Photosynthesis", "Plants make glucose from light, water and carbon dioxide."],
    ["Respiration", "Cells release energy from glucose using oxygen."],
  ]),
  pack("math", [["Quadratic equations", "Solve equations with a squared unknown."]]),
];
const kernelFor = (reply: string, env: Parameters<typeof testEnv>[0] = {}) => {
  const adapter = createFakeAdapter(() => reply, "device");
  return { adapter, kernel: createKernel({ adapter, env: () => testEnv(env), limits: { buckets: false, retry: false } }) };
};

describe("concept search", () => {
  it("finds concepts across packs, with the route to read each", () => {
    const hits = searchConceptsLocal("quadratic", catalog);
    expect(hits[0]!.concept.title).toBe("Quadratic equations");
    expect(hits[0]!.to).toBe("/w/w1/packs/math/learn/math-c0");
    expect(searchConceptsLocal("zebra", catalog)).toEqual([]);
  });
  it("makes no model call when the best hit is clear", async () => {
    const { kernel, adapter } = kernelFor("[2,1]");
    const out = await searchConcepts("quadratic", catalog, { kernel });
    expect(out.rankedBy).toBe("search");
    expect(adapter.calls).toHaveLength(0);
  });
  it("asks the model when two concepts are close, and reports who ranked them", async () => {
    const { kernel } = kernelFor("[2,1]");
    const plain = searchConceptsLocal("glucose", catalog);
    const out = await searchConcepts("glucose", catalog, { kernel });
    expect(plain).toHaveLength(2);
    expect(out.rankedBy).toBe("device");
    expect(out.hits.map((h) => h.concept.id)).toEqual([plain[1]!.concept.id, plain[0]!.concept.id]);
  });
  it("keeps a device-built pack on the device", async () => {
    const { kernel, adapter } = kernelFor("[2,1]", { device: "unavailable" });
    const built = [pack("notes", [["Photosynthesis", "glucose light"], ["Respiration", "glucose oxygen"]], { deviceBuilt: true })];
    expect((await searchConcepts("glucose", built, { kernel })).rankedBy).toBe("search");
    expect(adapter.calls).toHaveLength(0);
  });
});
