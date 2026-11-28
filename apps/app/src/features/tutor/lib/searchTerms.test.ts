import type { Pack } from "@learning-os/schema";
import { beforeEach, describe, expect, it } from "vitest";
import { ops } from "@/workers/ops";
import { packPassages, TERMS_MAX_CHARS } from "@/features/study/lib/passages";
import { passagesOfPack } from "./material";

const concept = (id: string, title: string, summary: string, standard: string, searchTerms?: Pack["concepts"][number]["searchTerms"]) => ({
  id,
  title,
  summary,
  prerequisites: [],
  explanations: { simple: standard, standard, deep: standard },
  sourceRefs: [],
  ...(searchTerms ? { searchTerms } : {}),
});

/** Only what the passage builders read: the pack's id, title and concepts. */
const build = (withTerms: boolean): Pick<Pack, "id" | "title" | "concepts"> => ({
    id: "beams",
    title: "Beams",
    concepts: [
      concept(
        "deflection",
        "Beam deflection",
        "How far a loaded beam moves from its unloaded line.",
        "Deflection is the displacement of a beam under load. It grows with span and load and falls with stiffness EI.",
        withTerms ? { questions: ["Why does my bridge sag in the middle?", "How much will a shelf droop under books?"], alsoCalled: ["sag", "droop"] } : undefined,
      ),
      concept("shear", "Shear force", "The internal force that slides one part of a beam past the next.", "Shear force is the sum of vertical forces on one side of a cut.", withTerms ? { questions: ["What force tries to slice a beam?"], alsoCalled: ["V"] } : undefined),
    ],
  });

const top = (query: string) => ops.bm25Search({ query, k: 1 })[0]?.passage.anchor;

describe("build-time search terms are indexed with the pack's passages", () => {
  beforeEach(() => ops.bm25Clear());

  it("adds one terms passage per concept that has terms, labelled with the concept", () => {
    const passages = packPassages(build(true));
    const terms = passages.filter((p) => p.id.endsWith("#terms"));
    expect(terms.map((p) => p.label)).toEqual(["Beam deflection", "Shear force"]);
    expect(terms[0]!.text).toContain("Why does my bridge sag in the middle?");
    expect(terms[0]!.text).toContain("Also called: sag, droop.");
    expect(packPassages(build(false)).some((p) => p.id.endsWith("#terms"))).toBe(false);
  });

  it("keeps the terms passage last in its concept, after the summary first, and short enough for a device turn", () => {
    const long = build(true);
    long.concepts[0]!.searchTerms = { questions: Array.from({ length: 8 }, (_, i) => `How does a loaded beam number ${i} move when the span and the load both grow?`), alsoCalled: ["sag", "droop"] };
    const ids = packPassages(long).filter((p) => p.id.startsWith("deflection#")).map((p) => p.id);
    expect(ids[0]).toBe("deflection#0");
    expect(ids.at(-1)).toBe("deflection#terms");
    const terms = packPassages(long).find((p) => p.id === "deflection#terms")!;
    expect(terms.text.length).toBeLessThanOrEqual(TERMS_MAX_CHARS);
    expect(terms.text.endsWith(" ")).toBe(false);
  });

  it("finds the right concept for a paraphrased question offline, with no model call, only once the terms are indexed", () => {
    const question = "why is my bridge sagging";
    ops.bm25Index({ passages: passagesOfPack(build(false)) });
    expect(top(question)).toBeUndefined();

    ops.bm25Clear();
    ops.bm25Index({ passages: passagesOfPack(build(true)) });
    expect(top(question)).toBe("Beam deflection");
    expect(top("shelf droop")).toBe("Beam deflection");
    expect(top("slice a beam")).toBe("Shear force");
  });
});
