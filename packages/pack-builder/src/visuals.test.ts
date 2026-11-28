import { PackSchema } from "@learning-os/schema";
import { describe, expect, it } from "vitest";
import { createPackBuilder, memoryCheckpointStore, pickGenerated, type BuildOptionsInput, type ImageFinder, type ImageQuery } from "./index";
import { harness, loadPrompts, loadProfiles, textSource, type FixtureOptions } from "./test-utils";

const prompts = loadPrompts();
const profiles = loadProfiles();
const options = (over: Partial<BuildOptionsInput> = {}): BuildOptionsInput => ({ title: "Cardiac output", profile: profiles["medicine"]!, level: "MBBS Year 1", language: "en", concurrency: 2, origin: "brief", ...over });
const DRAW = "draw one diagram";
const calls = (h: { adapter: { calls: { system?: string }[] } }, phrase: string) => h.adapter.calls.filter((c) => c.system?.includes(phrase)).length;
const TITLES = ["Cardiac output", "Stroke volume", "Heart rate", "Preload", "Afterload", "Contractility"];

function run(fixture: FixtureOptions, images?: ImageFinder, over: Partial<BuildOptionsInput> = {}) {
  const h = harness({ titles: TITLES, ...fixture });
  const builder = createPackBuilder({ kernel: h.kernel, prompts, store: memoryCheckpointStore(), newId: () => "v", ...(images ? { images } : {}) });
  return { h, outcome: builder.start({ sources: [textSource()], options: options(over) }) };
}

const finder = (hits: Record<string, boolean>, seen: ImageQuery[] = []): ImageFinder => ({
  async find(q) {
    seen.push(q);
    return hits[q.conceptTitle] ? { url: `https://upload.wikimedia.org/x/${encodeURIComponent(q.conceptTitle)}.png`, alt: `A photo of ${q.conceptTitle}`, credit: { author: "A. Author", license: "CC BY-SA 4.0", source: "https://commons.wikimedia.org/wiki/File:X.png" } } : undefined;
  },
});

describe("the visual plan (C15)", () => {
  it("draws at most 3 diagrams a unit, however many concepts ask for one", async () => {
    const { h, outcome } = run({});
    const out = await outcome;
    expect(calls(h, DRAW)).toBe(3);
    expect(out.built!.pack.diagrams.length).toBeLessThanOrEqual(3);
  });

  it("draws nothing for concepts the plan marks none", async () => {
    const { h, outcome } = run({ visual: (t) => (t === "Preload" ? { visual: "chart", visualReason: "A pressure curve." } : { visual: "none" }) });
    await outcome;
    expect(calls(h, DRAW)).toBe(1);
  });

  it("uses a free picture for an image concept, credited, and draws only where none was found, still within the cap", async () => {
    const seen: ImageQuery[] = [];
    const { h, outcome } = run({ visual: (t) => ({ visual: "image", imageQuery: `${t} photo` }) }, finder({ "Cardiac output": true, "Stroke volume": true }, seen));
    const out = await outcome;
    expect(seen.map((q) => q.query)).toContain("Cardiac output photo");
    const pack = PackSchema.parse(out.built!.pack);
    const pictures = pack.diagrams.filter((d) => d.format === "image");
    expect(pictures).toHaveLength(2);
    expect(pictures[0]!.credit).toMatchObject({ author: "A. Author", license: "CC BY-SA 4.0" });
    // Four concepts found no picture: three of them are drawn, the cap.
    expect(calls(h, DRAW)).toBe(3);
  });

  it("never searches for pictures with words from the learner's own material", async () => {
    const seen: ImageQuery[] = [];
    const { outcome } = run({ visual: () => ({ visual: "image" }) }, finder({}, seen), { origin: "learner" });
    await outcome;
    expect(seen).toEqual([]);
  });

  it("an outline from before the plan (no visual) draws nothing; marked concepts come before picture misses", () => {
    expect(pickGenerated([{ id: "a" }, { id: "b" }], new Set())).toEqual([]);
    const picked = pickGenerated([{ id: "a", visual: "image" as const }, { id: "b", visual: "diagram" as const }, { id: "c", visual: "chart" as const }, { id: "d", visual: "diagram" as const }], new Set(["a"]), 3);
    expect(picked.map((c) => c.id)).toEqual(["b", "c", "d"]);
  });
});
