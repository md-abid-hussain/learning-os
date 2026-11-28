import {
  CATALOG_COURSE_LIMITS,
  CATALOG_LIMITS,
  CATALOG_ORIGINS,
  CatalogCourseBodySchema,
  CatalogCourseDocSchema,
  CatalogCourseQuotaDocSchema,
  catalogCourseKey,
  catalogCourseWords,
  catalogQuotaDay,
  catalogSlug,
  type CatalogCourseBody,
  type CatalogLevel,
  type CatalogOrigin,
} from "@learning-os/schema";
import type { DraftCourse } from "@/features/course/lib/syllabus";
import { detectLanguage } from "@/lib/language";
import { matchTopic } from "./match";
import type { CatalogStore } from "./store";

/**
 * Courses in the shared catalog (ADR-011): outlines a learner can start from ("Or start from the catalog" on New course).
 * A catalog course holds only titles (units and their topics), never content: its topics are reused through the topic
 * catalog, so "N of M units ready" is how many units have every topic there now. Only outlines that came from the web (a
 * goal researched online, a public page) are published; a pasted or uploaded syllabus is not. Every course read is
 * validated with the schemas, and anything that does not validate is left out.
 */

/** What this module needs from Firestore (tests use a fake). */
export interface CatalogCourseIO {
  uid(): string | null;
  get(path: string): Promise<Record<string, unknown> | null>;
  /** Courses where `field` equals (or, for `words`, contains) `value`, at most `max`; each with its document id. */
  find(field: "subjectKey" | "words", value: string, max: number): Promise<{ id: string; data: Record<string, unknown> }[]>;
  /** Any courses, at most `max` (the catalog's first page). */
  list(max: number): Promise<{ id: string; data: Record<string, unknown> }[]>;
  /** One batch: the course (create) and the publisher's daily course count (set). */
  commitCourse(w: { key: string; course: Record<string, unknown>; quota: Record<string, unknown> }): Promise<void>;
  now(): unknown;
}

export interface CatalogCourse {
  key: string;
  title: string;
  level: CatalogLevel;
  language: string;
  kind?: string;
  unitCount: number;
  topicCount: number;
  outline: CatalogCourseBody;
}

export interface CatalogCourseListing extends CatalogCourse {
  /** Units whose every topic is in the catalog now ("N of M units ready"). */
  readyUnits: number;
  readyTopics: number;
  /** A few of its topics that are in the catalog, in course order: where a picture for the course is looked for. */
  pictureKeys: string[];
}

/** A free picture for a catalog course, with its credit (shown with it). */
export interface CoursePicture {
  url: string;
  alt: string;
  credit: { author: string; license: string; licenseUrl?: string; source: string };
}

export const SEARCH_LIMIT = 20;

export function parseCatalogCourse(id: string, raw: unknown): CatalogCourse | null {
  const doc = CatalogCourseDocSchema.safeParse(raw);
  if (!doc.success || id !== `${doc.data.subjectKey}~${doc.data.level}~${doc.data.language}`) return null;
  let body: unknown;
  try {
    body = JSON.parse(doc.data.body);
  } catch {
    return null;
  }
  const outline = CatalogCourseBodySchema.safeParse(body);
  if (!outline.success) return null;
  const d = doc.data;
  return { key: id, title: d.title, level: d.level, language: d.language, ...(d.kind ? { kind: d.kind } : {}), unitCount: outline.data.units.length, topicCount: outline.data.units.reduce((n, u) => n + u.topics.length, 0), outline: outline.data };
}

/** How ready a catalog course is: per unit, whether every topic is in the topic catalog (one index read for its subject). */
export async function withReadiness(store: CatalogStore, course: CatalogCourse): Promise<CatalogCourseListing> {
  const index = await store.index(course.title);
  let readyUnits = 0;
  let readyTopics = 0;
  const pictureKeys: string[] = [];
  for (const unit of course.outline.units) {
    const matched = unit.topics.flatMap((t) => {
      const m = matchTopic({ subject: course.title, title: t, level: course.level, language: course.language }, index);
      return m ? [m.key] : [];
    });
    readyTopics += matched.length;
    if (unit.topics.length > 0 && matched.length === unit.topics.length) readyUnits++;
    for (const k of matched) if (pictureKeys.length < 4 && !pictureKeys.includes(k)) pictureKeys.push(k);
  }
  return { ...course, readyUnits, readyTopics, pictureKeys };
}

/**
 * Catalog courses for a subject or a search term, most ready first. A term is matched on its first word (Firestore takes
 * one `array-contains`), then every word of it must be in the title; a term that is a whole title also finds that subject.
 */
export async function findCatalogCourses(io: CatalogCourseIO, store: CatalogStore, term: string): Promise<CatalogCourseListing[]> {
  const words = catalogCourseWords(term);
  if (words.length === 0) return [];
  const subjectKey = catalogSlug(term, CATALOG_LIMITS.subjectKey);
  const [bySubject, byWord] = await Promise.all([io.find("subjectKey", subjectKey, SEARCH_LIMIT).catch(() => []), io.find("words", words[0]!, SEARCH_LIMIT).catch(() => [])]);
  const seen = new Map<string, CatalogCourse>();
  for (const { id, data } of [...bySubject, ...byWord]) {
    if (seen.has(id)) continue;
    const course = parseCatalogCourse(id, data);
    if (!course) continue;
    const titleWords = new Set(catalogCourseWords(course.title));
    if (course.key.startsWith(`${subjectKey}~`) || words.every((w) => titleWords.has(w))) seen.set(id, course);
  }
  const listed = await Promise.all([...seen.values()].map((c) => withReadiness(store, c)));
  return listed.sort((a, b) => b.readyUnits / b.unitCount - a.readyUnits / a.unitCount || b.readyTopics - a.readyTopics || a.title.localeCompare(b.title));
}

/**
 * The course's picture: the first of its ready topics that carries a free picture (a licensed image with its credit, already
 * checked when the topic was read). Null when none has one: then no picture is shown.
 */
export async function coursePicture(store: Pick<CatalogStore, "getMany">, listing: Pick<CatalogCourseListing, "pictureKeys">): Promise<CoursePicture | null> {
  if (listing.pictureKeys.length === 0) return null;
  const topics = await store.getMany(listing.pictureKeys).catch(() => new Map());
  for (const key of listing.pictureKeys) {
    const d = topics.get(key)?.body.diagram as { format: string; content: string; alt: string; credit?: CoursePicture["credit"] } | undefined;
    if (d?.format === "image" && d.credit) return { url: d.content, alt: d.alt, credit: d.credit };
  }
  return null;
}

/** A first page of catalog courses (no search term), most ready first. */
export async function listCatalogCourses(io: CatalogCourseIO, store: CatalogStore, max = SEARCH_LIMIT): Promise<CatalogCourseListing[]> {
  const found = (await io.list(Math.min(max, 50)).catch(() => [])).flatMap(({ id, data }) => {
    const c = parseCatalogCourse(id, data);
    return c ? [c] : [];
  });
  const listed = await Promise.all(found.map((c) => withReadiness(store, c)));
  return listed.sort((a, b) => b.readyUnits / b.unitCount - a.readyUnits / a.unitCount || b.readyTopics - a.readyTopics || a.title.localeCompare(b.title));
}

/** One catalog course by key, with its readiness; null when it is missing or does not validate. */
export async function getCatalogCourse(io: CatalogCourseIO, store: CatalogStore, key: string): Promise<CatalogCourseListing | null> {
  const course = parseCatalogCourse(key, await io.get(`catalogCourses/${key}`).catch(() => null));
  return course ? withReadiness(store, course) : null;
}

/** The outline a learner's course gives a catalog course: units with their included topics; null when there is nothing. */
export function outlineOf(course: Pick<DraftCourse, "units">): CatalogCourseBody | null {
  const units = course.units
    .map((u) => ({ title: u.title.trim().slice(0, 120), topics: u.topics.filter((t) => t.included !== false && t.title.trim()).map((t) => t.title.trim().slice(0, 120)).slice(0, CATALOG_COURSE_LIMITS.topicsPerUnit) }))
    .filter((u) => u.title)
    .slice(0, CATALOG_COURSE_LIMITS.units);
  const parsed = CatalogCourseBodySchema.safeParse({ units });
  return parsed.success ? parsed.data : null;
}

export type PublishCourseResult = "published" | "exists" | "capped" | "refused" | "skipped";

/** Publishes run one at a time: each reads the daily count and writes the next one, so two at once would refuse the second. */
let publishing: Promise<unknown> = Promise.resolve();

/** Publish a learner's new course outline, once. Only a web origin is ever published (see the module note). */
export function publishCatalogCourse(
  io: CatalogCourseIO,
  input: Parameters<typeof publishNow>[1],
): Promise<PublishCourseResult> {
  const run = publishing.then(() => publishNow(io, input));
  publishing = run.catch(() => undefined);
  return run;
}

async function publishNow(
  io: CatalogCourseIO,
  input: { title: string; level: CatalogLevel; language: string; kind?: string; origin: CatalogOrigin | "pasted" | "file"; outline: CatalogCourseBody },
): Promise<PublishCourseResult> {
  const uid = io.uid();
  if (!uid || input.origin !== "web" || !(CATALOG_ORIGINS as readonly string[]).includes(input.origin)) return "skipped";
  const title = input.title.trim().slice(0, CATALOG_COURSE_LIMITS.title);
  const outline = CatalogCourseBodySchema.safeParse(input.outline);
  if (!title || !outline.success) return "skipped";
  const body = JSON.stringify(outline.data);
  if (body.length > CATALOG_COURSE_LIMITS.body) return "skipped";
  const key = catalogCourseKey({ title, level: input.level, language: input.language });
  if (await io.get(`catalogCourses/${key}`).catch(() => null)) return "exists";
  const day = catalogQuotaDay(new Date());
  const quota = CatalogCourseQuotaDocSchema.safeParse(await io.get(`catalogCourseQuota/${uid}`).catch(() => null));
  const count = quota.success && quota.data.day === day ? quota.data.count + 1 : 1;
  if (count > CATALOG_COURSE_LIMITS.perDay) return "capped";
  const kind = input.kind?.trim().slice(0, CATALOG_COURSE_LIMITS.kind);
  try {
    await io.commitCourse({
      key,
      course: {
        schemaVersion: 1,
        title,
        subjectKey: catalogSlug(title, CATALOG_LIMITS.subjectKey),
        level: input.level,
        language: input.language,
        ...(kind ? { kind } : {}),
        origin: input.origin,
        unitCount: outline.data.units.length,
        topicCount: outline.data.units.reduce((n, u) => n + u.topics.length, 0),
        words: catalogCourseWords(title),
        body,
        builtBy: uid,
        createdAt: io.now(),
      },
      quota: { day, count, lastKey: key, updatedAt: io.now() },
    });
    return "published";
  } catch {
    return (await io.get(`catalogCourses/${key}`).catch(() => null)) ? "exists" : "refused";
  }
}

/**
 * "Use and pick topics": a learner's own draft of a catalog course, for New course's topic picker. Every topic starts
 * included; nothing is saved or built until the learner adds the course.
 */
export function draftFromCatalogCourse(course: CatalogCourse): DraftCourse {
  const units = course.outline.units.map((u, i) => {
    const base = `u-${catalogSlug(u.title, 28)}`;
    return { id: base, title: u.title, order: i, topics: u.topics.map((t, k) => ({ id: `t${k + 1}`, title: t })), status: "outline" as const };
  });
  // Unit ids must be unique: a repeated title gets the next free number ("Intro", "Intro", "Intro 2" stay apart).
  const taken = new Set<string>();
  for (const u of units) {
    let id = u.id;
    for (let n = 2; taken.has(id); n++) id = `${u.id}-${n}`;
    taken.add(id);
    u.id = id;
  }
  return {
    id: `c-${catalogSlug(course.title, 28)}`,
    title: course.title,
    units,
    exams: [],
    deps: Object.fromEntries(units.map((u) => [u.id, []])),
    language: course.language || detectLanguage(course.title),
    level: course.level,
  };
}

/** Where New course opens a catalog course for picking topics. */
export const catalogCourseRoute = (key: string): string => `/course/new?catalog=${encodeURIComponent(key)}`;
