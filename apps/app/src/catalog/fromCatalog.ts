import { topicsToBuild, type Course, type Pack, type Unit } from "@learning-os/schema";
import { assemblePack, slug, type BuildState, type SubjectProfile } from "@learning-os/pack-builder";
import { db } from "@/data/db";
import { packIdFor, profileForUnit } from "@/features/course/lib/build";
import { updateUnit } from "@/features/course/lib/store";
import { baseLanguage } from "@/lib/language";
import type { CatalogStore, CatalogTopic } from "./store";
import { matchAcross } from "./match";
import { courseSubject, courseSubjects } from "./useTopicMatches";

/**
 * A unit whose every picked topic is already in the shared catalog needs no build: its pack is put together on the device from
 * those topics, one concept each, in the learner's order (plan 3.4: "the rest are copied in at once"). Null when any picked
 * topic is missing or does not validate, or the result is not a valid pack; then the unit is built as usual.
 */
export async function packFromCatalog(
  store: CatalogStore,
  course: Pick<Course, "id" | "title" | "subject" | "level" | "language">,
  unit: Unit,
  opts: { packId: string; profile: SubjectProfile },
): Promise<Pack | null> {
  const picked = topicsToBuild(unit.topics);
  if (picked.length === 0) return null;
  const subject = courseSubject(course);
  const level = course.level ?? "beginner";
  const language = baseLanguage(course.language ?? "en") || "en";
  const keys = picked.map((t) => t.catalogKey);
  // Topics matched in review carry their key; any other is matched now.
  if (keys.some((k) => !k)) {
    const found = await matchAcross(store, courseSubjects(course), picked.map((t) => ({ title: t.title, level, language })));
    found.forEach((m, i) => {
      if (!keys[i] && m) keys[i] = m.key;
    });
  }
  if (keys.some((k) => !k)) return null;
  const topics = await store.getMany(keys as string[]);
  const ordered = (keys as string[]).map((k) => topics.get(k));
  if (ordered.some((t) => !t)) return null;
  return assembleFrom(ordered as CatalogTopic[], { title: unit.title, packId: opts.packId, profile: opts.profile, subject, level, language });
}

/** The builder's own assembly step over catalog topics, so a copied unit has the same ids, checks and shape as a built one. */
export function assembleFrom(topics: readonly CatalogTopic[], o: { title: string; packId: string; profile: SubjectProfile; subject: string; level: string; language: string }): Pack | null {
  const taken = new Set<string>();
  const outline = topics.map((t) => {
    let id = slug(t.body.title, "concept").slice(0, 60);
    for (let n = 2; taken.has(id); n++) id = `${slug(t.body.title, "concept").slice(0, 56)}-${n}`;
    taken.add(id);
    return { id, title: t.body.title, summary: t.body.summary, prerequisiteIds: [], sourceRefs: [], unitIds: [] };
  });
  const sections = Object.fromEntries(outline.map((c, i) => [c.id, { conceptId: c.id, status: "done", attempts: 0, data: topics[i]!.body.section }]));
  const diagrams = Object.fromEntries(
    outline.flatMap((c, i) => {
      const d = topics[i]!.body.diagram;
      return d ? [[c.id, { conceptId: c.id, status: "done", format: d.format, content: d.content, alt: d.alt }]] : [];
    }),
  );
  const state = { outline, sections, diagrams, options: { title: o.title, packId: o.packId, profile: o.profile, subject: o.subject, level: o.level, language: o.language } } as unknown as BuildState;
  const result = assemblePack(state);
  return result.ok ? { ...result.pack, builtOn: "cloud" } : null;
}

/**
 * Every unit of a new course whose picked topics are all in the catalog gets its pack now, on this device, and is ready
 * at once. Returns the ids of the units copied; the others are built as usual. Never throws: a failure means "build it".
 */
export async function copyReadyUnits(store: CatalogStore, course: Course): Promise<Set<string>> {
  const done = new Set<string>();
  for (const unit of course.units) {
    const picked = topicsToBuild(unit.topics);
    if (picked.length === 0 || picked.some((t) => !t.catalogKey)) continue;
    try {
      const profile = profileForUnit(course, unit, "");
      if (!profile) continue;
      const packId = packIdFor(course.id, unit.id);
      // Never replace a pack this device already has (a course added again under the same title has the same ids).
      if (await db.packs.get(packId)) continue;
      const pack = await packFromCatalog(store, course, unit, { packId, profile });
      if (!pack) continue;
      await db.packs.put({ id: pack.id, courseId: course.id, unitIndex: unit.order + 1, title: pack.title, pack, updatedAt: Date.now() });
      await updateUnit(course.id, unit.id, { status: "ready", packId: pack.id, error: undefined, readyConcepts: undefined });
      done.add(unit.id);
    } catch (e) {
      console.warn("Copying a unit from the catalog did not work; it is built instead", e);
    }
  }
  return done;
}
