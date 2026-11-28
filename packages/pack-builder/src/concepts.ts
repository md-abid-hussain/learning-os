import { DiagramReplySchema, SectionSchema, type SectionOutput } from "./schemas";

/**
 * Where a build's content comes from (plan C6; the privacy boundary of the shared catalog). Only content written from the
 * syllabus outline, a study brief or the web may be shared with other learners. Anything built from the learner's own files
 * or library sources is `learner` and is never published. A build that does not say is `learner`: the safe side is the default.
 */
export type ConceptOrigin = "outline" | "brief" | "web" | "learner";

export const CONCEPT_ORIGINS: readonly ConceptOrigin[] = ["outline", "brief", "web", "learner"];

export const isShareable = (origin: ConceptOrigin): origin is Exclude<ConceptOrigin, "learner"> => origin !== "learner";

/** What identifies a concept for reuse: the same subject, title, level and language is the same concept. */
export interface ConceptKey {
  /** The learner's words for the subject (the course title), or the profile's name. */
  subject: string;
  title: string;
  summary: string;
  level: string;
  language: string;
  /** The subject profile the content was written for (its question mix and tone). */
  profileId: string;
  /** The unit's picked syllabus topics; a topic the picker matched to the shared catalog carries its key. */
  unitTopics?: readonly { title: string; catalogKey?: string }[];
}

export interface ProvidedDiagram {
  format: "svg" | "mermaid";
  content: string;
  alt: string;
}

/** A concept another build already wrote: the section the model would return, and its diagram if it had one. */
export interface ProvidedConcept {
  section: SectionOutput;
  diagram?: ProvidedDiagram;
}

/** What is published once a concept is final. Never for `learner` content. */
export interface PublishedConcept extends ProvidedConcept {
  origin: Exclude<ConceptOrigin, "learner">;
}

/**
 * Somewhere concepts can come from and go to: the shared catalog implements it (session 3). The builder asks `lookup`
 * before writing a concept, and a hit is used instead of a model call. It calls `publish` once a concept it wrote is final
 * (after its diagram and answer checks), and only when the build's origin is shareable. Both are best effort: an error or
 * an abort in either never fails a build.
 */
export interface ConceptProvider {
  lookup(key: ConceptKey, signal?: AbortSignal): Promise<ProvidedConcept | undefined>;
  publish(key: ConceptKey, concept: PublishedConcept): Promise<void>;
}

/** The default: nothing is looked up and nothing is published. */
export const noConceptProvider: ConceptProvider = {
  lookup: async () => undefined,
  publish: async () => undefined,
};

/**
 * A provided concept, checked: it comes from other people's builds, so it is data to validate, never trusted. Anything
 * that does not parse is a miss, and the concept is written here instead.
 */
export function checkProvided(value: unknown): ProvidedConcept | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const v = value as { section?: unknown; diagram?: unknown };
  const section = SectionSchema.safeParse(v.section);
  if (!section.success) return undefined;
  const diagram = v.diagram === undefined || v.diagram === null ? undefined : DiagramReplySchema.safeParse({ diagram: v.diagram });
  return { section: section.data, ...(diagram?.success && diagram.data.diagram ? { diagram: diagram.data.diagram } : {}) };
}
