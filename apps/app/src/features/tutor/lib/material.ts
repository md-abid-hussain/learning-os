import type { Pack, Passage } from "@learning-os/schema";
import { db, type CourseRow, type PackRow } from "@/data/db";
import { bm25Retriever } from "@/features/library/lib/retriever";
import { hash } from "@/workers/text";
import { packPassages } from "@/features/study/lib/passages";

/**
 * What a tutor can read about a course: the passages of its unit packs (each concept's summary, explanation paragraphs and key
 * points), plus any library source the learner pinned. Pack passages get stable ids from the pack, concept and text, so a
 * rebuilt pack replaces its own passages in the index.
 */
export function passagesOfPack(pack: Pick<Pack, "id" | "concepts" | "title">): Passage[] {
  return packPassages(pack).map((p, ord) => {
    const text = p.text.slice(0, 3900);
    return {
      id: `pk-${hash(pack.id)}-${hash(p.id)}-${hash(text)}`,
      sourceId: pack.id,
      ord,
      text,
      anchor: p.label,
      tokens: Math.max(1, Math.ceil(text.length / 4)),
    };
  });
}

export interface CourseMaterial {
  passages: Passage[];
  /** Source id (a pack id or a library source id) to what the citation chip calls it. */
  titles: Map<string, string>;
  tokens: number;
  /** The course card as a passage (indexed, so a search can find it, and citable), when the scope is a course. */
  card?: Passage;
  /** The course's own words, for query expansion: concept, unit and topic titles, and other names its concepts go by. */
  vocabulary: string[];
}

/** What the citation chip calls the course card. */
export const CARD_TITLE = "Course outline";

/**
 * All the material of a course, or of everything on the device when `courseId` is null. A course reads its unit packs, the
 * library sources added to it and any the learner pinned, and its course card (MD-511).
 */
export async function loadMaterial(courseId: string | null, pinnedSourceIds: readonly string[] = []): Promise<CourseMaterial> {
  const rows = courseId ? await db.packs.where("courseId").equals(courseId).toArray() : await db.packs.toArray();
  const titles = new Map<string, string>();
  const passages: Passage[] = [];
  for (const row of rows) {
    const pack = row.pack as Pack;
    if (!pack?.concepts) continue;
    titles.set(pack.id, row.title);
    passages.push(...passagesOfPack(pack));
  }
  // A course reads the sources added to it (status ready), not only the ones pinned in this thread.
  const courseSources = courseId ? ((await db.sources.where("courseId").equals(courseId).toArray()).filter((s) => s.status === "ready").map((s) => s.id) as string[]) : [];
  const sourceIds = courseId ? [...new Set([...courseSources, ...pinnedSourceIds])] : ((await db.sources.where("status").equals("ready").primaryKeys()) as string[]);
  for (const id of sourceIds) {
    const source = await db.sources.get(id);
    if (!source) continue;
    titles.set(id, source.title);
    passages.push(...(await db.passages.where("sourceId").equals(id).sortBy("ord")));
  }
  const course = courseId ? await db.courses.get(courseId) : undefined;
  const units = course ? outlineUnits(course, rows) : [];
  const vocabulary = courseVocabulary(units, rows);
  const scoped = restrictToPinned({ passages, titles, tokens: 0, vocabulary }, pinnedSourceIds);
  if (!course || units.length === 0) return scoped;
  // The card is always in reach, pins or not: it is what a question about the course is answered from.
  const card = cardPassage(courseId!, formatOutline(course.title, units, course.unitIndex || null, COURSE_CARD_CHARS, course.course?.level));
  return { ...scoped, passages: [...scoped.passages, card], titles: new Map([...scoped.titles, [card.sourceId, CARD_TITLE]]), tokens: scoped.tokens + card.tokens, card };
}

/**
 * A thread with pinned sources reads only those. A pin whose source is gone is ignored; if none of the pins is left the thread
 * reads everything again, instead of an empty course.
 */
export function restrictToPinned(material: Omit<CourseMaterial, "vocabulary"> & { vocabulary?: string[] }, pinned: readonly string[]): CourseMaterial {
  const live = new Set(pinned.filter((id) => material.titles.has(id)));
  const passages = live.size > 0 ? material.passages.filter((p) => live.has(p.sourceId)) : material.passages;
  const titles = live.size > 0 ? new Map([...material.titles].filter(([id]) => live.has(id))) : material.titles;
  return { passages, titles, tokens: passages.reduce((n, p) => n + p.tokens, 0), vocabulary: material.vocabulary ?? [] };
}

export interface PinChoice {
  id: string;
  title: string;
  kind: "unit" | "source";
}

/** What a learner can pin: the course's units, then every ready library source. */
export async function pinChoices(courseId: string | null): Promise<PinChoice[]> {
  const rows = courseId ? await db.packs.where("courseId").equals(courseId).toArray() : await db.packs.toArray();
  const units = rows.filter((r) => (r.pack as Pack | undefined)?.concepts).map((r): PinChoice => ({ id: (r.pack as Pack).id, title: r.title, kind: "unit" }));
  const sources = (await db.sources.where("status").equals("ready").toArray()).map((s): PinChoice => ({ id: s.id, title: s.title, kind: "source" }));
  return [...units, ...sources];
}

export interface OutlineUnit {
  title: string;
  /** Built units list their concepts; units not built yet list their planned topics. */
  built: boolean;
  concepts: string[];
}

/** The course card's size: about 400 tokens, so it fits every prompt, the device's included. */
export const COURSE_CARD_CHARS = 1600;

/**
 * The course as the tutor should know it (MD-511): its title and level, its units in order and each unit's concepts, and where
 * the learner is. Questions about the course itself ("what is this course about", "what comes next") are answered from this,
 * not from whichever passages a search happened to return. Built in code from the course record and the packs: no model call.
 */
export function formatOutline(title: string, units: readonly OutlineUnit[], current: number | null, max: number, level?: string): string {
  const head = `Course: ${title} (${level ? `${level}, ` : ""}${units.length} ${units.length === 1 ? "unit" : "units"}).${current ? ` The learner is on unit ${current}.` : ""}`;
  const lines = units.map((u, i) => {
    const list = u.concepts.length ? `: ${u.concepts.join("; ")}` : "";
    return `Unit ${i + 1}. ${u.title}${u.built ? "" : " (not built yet; planned topics)"}${list}`;
  });
  const text = [head, ...lines].join("\n");
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

const conceptsOf = (pack: unknown) => ((pack as Pack | undefined)?.concepts ?? []).map((c) => c.title);

/** The course's units in order, from its syllabus when it has one, else from its packs. */
function outlineUnits(course: CourseRow, rows: readonly PackRow[]): OutlineUnit[] {
  const packs = [...rows].sort((a, b) => a.unitIndex - b.unitIndex);
  const byPackId = new Map(packs.map((p) => [(p.pack as Pack | undefined)?.id ?? p.id, p]));
  if (!course.course?.units.length) return packs.map((p) => ({ title: p.title, built: true, concepts: conceptsOf(p.pack) }));
  return [...course.course.units]
    .sort((a, b) => a.order - b.order)
    .map((u) => {
      const pack = u.packId ? byPackId.get(u.packId) : undefined;
      return pack ? { title: u.title, built: true, concepts: conceptsOf(pack.pack) } : { title: u.title, built: false, concepts: u.topics.filter((t) => t.included !== false && !t.known).map((t) => t.title) };
    });
}

/**
 * Every name the course uses: unit titles, concept and topic titles, and the other names a concept goes by when its pack has
 * them (`searchTerms.alsoCalled`, written at build time; older packs have none).
 */
function courseVocabulary(units: readonly OutlineUnit[], rows: readonly PackRow[]): string[] {
  const words = new Set<string>();
  for (const u of units) {
    words.add(u.title);
    for (const c of u.concepts) words.add(c);
  }
  for (const row of rows) {
    for (const c of (row.pack as Pack | undefined)?.concepts ?? []) {
      words.add(c.title);
      const also = (c as { searchTerms?: { alsoCalled?: unknown } }).searchTerms?.alsoCalled;
      if (Array.isArray(also)) for (const a of also) if (typeof a === "string" && a.trim()) words.add(a.trim());
    }
  }
  return [...words];
}

/** The card as a passage of its own source, so it is indexed with the rest and cited as "Course outline". One id per course: a new card replaces the old one in the index. */
export function cardPassage(courseId: string, text: string): Passage {
  return { id: `card-${hash(courseId)}`,sourceId: `card-${hash(courseId)}`, ord: 0, text, anchor: CARD_TITLE, tokens: Math.max(1, Math.ceil(text.length / 4)) };
}

/** The card of a course on this device, or "" for the everything scope or a course with nothing in it yet. */
export async function courseOutline(courseId: string | null, max: number = COURSE_CARD_CHARS): Promise<string> {
  if (!courseId) return "";
  const course = await db.courses.get(courseId);
  if (!course) return "";
  const units = outlineUnits(course, await db.packs.where("courseId").equals(courseId).toArray());
  return units.length ? formatOutline(course.title, units, course.unitIndex || null, max, course.course?.level) : "";
}

/** Put a material's passages in the worker's index (replacing the same ids), so a question can be matched against them. */
export async function indexMaterial(material: CourseMaterial): Promise<void> {
  await bm25Retriever.index(material.passages);
}
