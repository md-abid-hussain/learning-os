import type { Pack } from "@learning-os/schema";
import type { ConceptSource } from "./script";

/**
 * The audio overview of a unit (P9b): a two-voice conversation about the whole unit, written from what the pack already
 * states (concept titles, summaries and key points) and nothing else. It reuses the lesson pipeline in `generate.ts`, so the
 * script is a Kernel task, the speech is the Kernel's `tts` class and the result is cached on this device.
 */

/** Every overview of a unit is stored as one lesson of this concept id, so a unit has at most one current overview per mode. */
export const OVERVIEW_CONCEPT_ID = "overview";
/** The audio cache is per device and per workspace database; this id only groups a unit's lessons. */
export const LOCAL_WORKSPACE = "device";

/** The unit as a source for the script writer. The pack's own words, in order, bounded by the script task. */
export function overviewSource(pack: Pick<Pack, "title" | "subject" | "concepts">): ConceptSource {
  const list = pack.concepts.map((c, i) => `${i + 1}. ${c.title}: ${c.summary}`).join("\n");
  const detail = pack.concepts
    .map((c) => `${c.title}: ${c.summary}${c.keyPoints?.length ? ` ${c.keyPoints.slice(0, 3).join(" ")}` : ""}`)
    .join("\n");
  return {
    title: pack.title,
    summary: `A unit of ${pack.concepts.length} ${pack.concepts.length === 1 ? "concept" : "concepts"} in ${pack.subject}. In order:\n${list}`,
    explanations: { simple: list, standard: detail, deep: detail },
  };
}
