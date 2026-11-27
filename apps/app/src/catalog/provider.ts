import type { Course } from "@learning-os/schema";
import { isShareable, type ConceptKey, type ConceptProvider } from "@learning-os/pack-builder";
import { baseLanguage } from "@/lib/language";
import { toLevel } from "@/features/course/lib/syllabus";
import type { CatalogStore } from "./store";

/**
 * The shared catalog as the Pack Builder's concept provider (ADR-011): before writing a concept the builder asks for it, and a
 * topic someone else built (same subject, title, level and language, or a close title) replaces the model call. After a
 * build, every concept it wrote is published, but only when the build's sources were the outline, a study brief or the web:
 * a build from the learner's own files or library is never published (claim `privacy-stance`). The builder checks what comes
 * back as well; this side checks it before it hands it over.
 */

/** The course a build key belongs to, so the catalog uses the course's own subject and level (the builder passes its title). */
export type CourseFor = (subjectFromBuilder: string) => Promise<Pick<Course, "title" | "subject" | "level" | "language"> | undefined>;

export function catalogParts(key: Pick<ConceptKey, "subject" | "title" | "level" | "language">, course: Pick<Course, "title" | "subject" | "level" | "language"> | undefined) {
  return {
    subject: course?.subject?.trim() || course?.title || key.subject,
    title: key.title,
    level: course?.level ?? toLevel(key.level),
    language: baseLanguage(course?.language ?? key.language) || "en",
  };
}

export function createCatalogProvider(store: CatalogStore, courseFor: CourseFor, model = "cloud"): ConceptProvider {
  return {
    async lookup(key, signal) {
      if (signal?.aborted) return undefined;
      const parts = catalogParts(key, await courseFor(key.subject));
      const [match] = await store.match([parts]);
      if (!match || signal?.aborted) return undefined;
      const topic = (await store.getMany([match.key])).get(match.key);
      if (!topic) return undefined;
      return { section: topic.body.section, ...(topic.body.diagram ? { diagram: topic.body.diagram } : {}) };
    },
    async publish(key, concept) {
      // The builder only calls this for a shareable build; checked again here, because publishing is the one way out.
      if (!isShareable(concept.origin)) return;
      const course = await courseFor(key.subject);
      const parts = catalogParts(key, course);
      await store.publish({
        ...parts,
        subjectLabel: parts.subject,
        body: { title: key.title, summary: key.summary, section: concept.section, ...(concept.diagram ? { diagram: concept.diagram } : {}) },
        origin: concept.origin,
        model,
      });
    },
  };
}
