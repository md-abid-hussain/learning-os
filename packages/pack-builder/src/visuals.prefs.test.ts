import { describe, expect, it } from "vitest";
import { checkProvided, createPackBuilder, isPictureUrl, memoryCheckpointStore, type BuildOptionsInput, type ConceptProvider, type ImageFinder, type PublishedConcept } from "./index";
import { harness, loadPrompts, loadProfiles, textSource, type FixtureOptions } from "./test-utils";

const prompts = loadPrompts();
const profiles = loadProfiles();
const TITLES = ["Cardiac output", "Stroke volume", "Heart rate", "Preload"];
const DRAW = "draw one diagram";
const calls = (h: { adapter: { calls: { system?: string }[] } }, phrase: string) => h.adapter.calls.filter((c) => c.system?.includes(phrase)).length;
const credit = { author: "A. Author", license: "CC0", source: "https://www.flickr.com/photos/x/1" };
const always: ImageFinder = { find: async (q) => ({ url: `https://api.openverse.org/v1/images/${encodeURIComponent(q.conceptTitle)}/thumb/`, alt: q.conceptTitle, credit }) };

function run(fixture: FixtureOptions, over: Partial<BuildOptionsInput>, deps: { images?: ImageFinder; concepts?: ConceptProvider } = {}) {
  const h = harness({ titles: TITLES, ...fixture });
  const builder = createPackBuilder({ kernel: h.kernel, prompts, store: memoryCheckpointStore(), newId: () => "p", ...deps });
  return { h, outcome: builder.start({ sources: [textSource()], options: { title: "Heart", profile: profiles["medicine"]!, level: "x", language: "en", concurrency: 2, origin: "brief", ...over } }) };
}

describe("course settings for visuals", () => {
  it("Diagrams off draws nothing, while free pictures are still used", async () => {
    const { h, outcome } = run({ visual: (t) => (t === "Preload" ? { visual: "image" } : { visual: "diagram" }) }, { steps: { diagrams: false } }, { images: always });
    const out = await outcome;
    expect(calls(h, DRAW)).toBe(0);
    expect(out.built!.pack.diagrams.map((d) => d.format)).toEqual(["image"]);
  });

  it("Free pictures off: image concepts are drawn instead, within the cap, and no search is made", async () => {
    let searched = 0;
    const { h, outcome } = run({ visual: () => ({ visual: "image" }) }, { pictures: false }, { images: { find: async () => (searched++, undefined) } });
    await outcome;
    expect(searched).toBe(0);
    expect(calls(h, DRAW)).toBe(3);
  });

  it("publishes a concept's picture with its credit, and reuses one from the catalog only when it checks out", async () => {
    const published: PublishedConcept[] = [];
    const provider: ConceptProvider = { lookup: async () => undefined, publish: async (_k, c) => void published.push(c) };
    await run({ visual: () => ({ visual: "image" }) }, {}, { images: always, concepts: provider }).outcome;
    expect(published.some((c) => c.diagram?.format === "image" && "credit" in c.diagram && c.diagram.credit.license === "CC0")).toBe(true);
    const section = { explanations: { simple: "s", standard: "s", deep: "s" }, questions: [], workedExamples: [], keyPoints: [] };
    expect(checkProvided({ section, diagram: { format: "image", content: "https://api.openverse.org/v1/images/x/thumb/", alt: "A heart", credit } })?.diagram?.format).toBe("image");
    expect(checkProvided({ section, diagram: { format: "image", content: "https://evil.example/x.png", alt: "A heart", credit } })?.diagram).toBeUndefined();
    expect(checkProvided({ section, diagram: { format: "image", content: "https://upload.wikimedia.org/x.png", alt: "A heart", credit: { author: "A" } } })?.diagram).toBeUndefined();
    expect(checkProvided({ section, diagram: { format: "image", content: "https://upload.wikimedia.org/x.png", alt: "A", credit: { ...credit, source: "javascript:alert(1)" } } })?.diagram).toBeUndefined();
    expect(isPictureUrl("http://upload.wikimedia.org/x.png")).toBe(false);
  });
});
