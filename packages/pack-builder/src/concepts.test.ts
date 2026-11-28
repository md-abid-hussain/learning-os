import { PackSchema } from "@learning-os/schema";
import { describe, expect, it } from "vitest";
import { createPackBuilder, memoryCheckpointStore, resolveOptions, type BuildOptionsInput, type ConceptKey, type ConceptProvider, type PublishedConcept } from "./index";
import { GOOD_SVG, TITLES, harness, loadPrompts, loadProfiles, textSource } from "./test-utils";

const prompts = loadPrompts();
const profiles = loadProfiles();
const options = (over: Partial<BuildOptionsInput> = {}): BuildOptionsInput => ({ title: "Cardiac output and its regulation", profile: profiles["medicine"]!, level: "MBBS Year 1", language: "en", concurrency: 1, ...over });
const calls = (h: { adapter: { calls: { system?: string }[] } }, phrase: string) => h.adapter.calls.filter((c) => c.system?.includes(phrase)).length;
const SECTION = "teaching content for one concept";

const catalogSection = {
  explanations: { simple: "From the catalog, simply.", standard: "From the catalog.", deep: "From the catalog, in depth." },
  questions: [{ type: "mcq", stem: "Which is right?", options: ["A thing", "Another"], answer: "A thing", hintLadder: ["Think."] }],
  workedExamples: [],
  keyPoints: [],
};

function fakeProvider(hits: Record<string, unknown> = {}, opts: { throwOnLookup?: boolean; throwOnPublish?: boolean } = {}) {
  const lookups: ConceptKey[] = [];
  const published: { key: ConceptKey; concept: PublishedConcept }[] = [];
  const provider: ConceptProvider = {
    async lookup(key) {
      lookups.push(key);
      if (opts.throwOnLookup) throw new Error("catalog down");
      return hits[key.title] as never;
    },
    async publish(key, concept) {
      if (opts.throwOnPublish) throw new Error("rules said no");
      published.push({ key, concept });
    },
  };
  return { provider, lookups, published };
}

function build(provider: ConceptProvider, over: Partial<BuildOptionsInput> = {}) {
  const h = harness();
  const builder = createPackBuilder({ kernel: h.kernel, prompts, store: memoryCheckpointStore(), newId: () => "b", concepts: provider });
  return { h, run: () => builder.start({ sources: [textSource()], options: options(over) }) };
}

describe("the concept provider hook", () => {
  it("uses a concept someone already wrote instead of a model call, with its diagram, and keys it by subject, title, level and language", async () => {
    const p = fakeProvider({ [TITLES[0]!]: { section: catalogSection, diagram: { format: "svg", content: GOOD_SVG, alt: "A diagram" } } });
    const { h, run } = build(p.provider, { subject: "Physiology", origin: "brief" });
    const outcome = await run();
    expect(outcome.status).toMatch(/^complete/);
    expect(calls(h, SECTION)).toBe(TITLES.length - 1);
    expect(calls(h, "draw one diagram")).toBe(TITLES.length - 1);
    const pack = PackSchema.parse(outcome.built!.pack);
    expect(pack.concepts[0]!.explanations.standard).toBe("From the catalog.");
    expect(pack.diagrams.some((d) => d.conceptId === pack.concepts[0]!.id)).toBe(true);
    expect(p.lookups[0]).toMatchObject({ subject: "Physiology", title: TITLES[0], level: "MBBS Year 1", language: "en", profileId: "medicine" });
    expect(outcome.state.sections[pack.concepts[0]!.id]!.from).toBe("provider");
  });

  it("hands the provider the unit's picked topics with their catalog keys", async () => {
    const p = fakeProvider();
    await build(p.provider, { topics: [{ title: "Cardiac output", catalogKey: "physiology~cardiac-output~beginner~en" }, { title: "Bad key", catalogKey: "NOT A KEY" }] }).run();
    expect(p.lookups[0]!.unitTopics).toEqual([{ title: "Cardiac output", catalogKey: "physiology~cardiac-output~beginner~en" }, { title: "Bad key" }]);
  });

  it("treats bad catalog data, or a lookup that fails, as a miss and writes the concept here", async () => {
    const bad = fakeProvider({ [TITLES[0]!]: { section: { explanations: { simple: "" } } } });
    const a = build(bad.provider);
    expect((await a.run()).status).toMatch(/^complete/);
    expect(calls(a.h, SECTION)).toBe(TITLES.length);
    const down = fakeProvider({}, { throwOnLookup: true });
    const b = build(down.provider);
    expect((await b.run()).status).toMatch(/^complete/);
    expect(calls(b.h, SECTION)).toBe(TITLES.length);
  });

  it("publishes each concept written here once it is final, with its diagram, when the content came from a brief or the web", async () => {
    const p = fakeProvider({ [TITLES[1]!]: { section: catalogSection } });
    const { run } = build(p.provider, { origin: "web" });
    const outcome = await run();
    // The concept that came from the catalog is not published again.
    expect(p.published.map((x) => x.key.title)).toEqual([TITLES[0], TITLES[2]]);
    expect(p.published.every((x) => x.concept.origin === "web")).toBe(true);
    expect(p.published[0]!.concept.diagram?.format).toBeDefined();
    expect(Object.values(outcome.state.sections).filter((s) => s.published)).toHaveLength(2);
  });

  it("never publishes content built from the learner's own material, which is also the default", async () => {
    for (const over of [{ origin: "learner" as const }, {}]) {
      const p = fakeProvider();
      await build(p.provider, over).run();
      expect(p.lookups.length).toBe(TITLES.length);
      expect(p.published).toEqual([]);
    }
    expect(resolveOptions(options({ origin: "nonsense" as never })).origin).toBe("learner");
  });

  it("a publish that fails does not fail the build", async () => {
    const p = fakeProvider({}, { throwOnPublish: true });
    const outcome = await build(p.provider, { origin: "brief" }).run();
    expect(outcome.status).toMatch(/^complete/);
    expect(Object.values(outcome.state.sections).some((s) => s.published)).toBe(false);
  });
});
