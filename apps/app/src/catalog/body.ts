import { checkProvided, validateDiagram, type ProvidedConcept } from "@learning-os/pack-builder";

/**
 * What a catalog topic's `body` holds: the concept's title and summary, and the section the Pack Builder writes for it (its
 * explanations, questions, worked examples and key points), with its diagram if it had one. The same shape the builder's
 * concept provider takes, so a topic someone else built replaces a model call one for one.
 */
export interface CatalogBody extends ProvidedConcept {
  title: string;
  summary: string;
}

const MAX_TEXT = 300;

/**
 * A stored body, checked: it comes from other people's builds, so it is untrusted data. The section must pass the builder's
 * schema, and a diagram must pass the same sanitiser the builder uses (an SVG is rebuilt from an allowlist; a bad one is
 * dropped, not the topic). Anything else is null.
 */
export function parseCatalogBody(raw: unknown): CatalogBody | null {
  if (typeof raw !== "object" || raw === null) return null;
  const v = raw as { title?: unknown; summary?: unknown };
  if (typeof v.title !== "string" || typeof v.summary !== "string") return null;
  const title = v.title.trim().slice(0, MAX_TEXT);
  const summary = v.summary.trim().slice(0, 2000);
  if (!title || !summary) return null;
  const provided = checkProvided(raw);
  if (!provided) return null;
  const { diagram, section } = provided;
  if (!diagram) return { title, summary, section };
  // A picture (a licensed image with its credit) was already checked by `checkProvided`; drawn diagrams are re-sanitised.
  if (diagram.format !== "svg" && diagram.format !== "mermaid") return { title, summary, section, diagram };
  const verdict = validateDiagram(diagram.format, diagram.content);
  return verdict.ok ? { title, summary, section, diagram: { ...diagram, content: verdict.content } } : { title, summary, section };
}
