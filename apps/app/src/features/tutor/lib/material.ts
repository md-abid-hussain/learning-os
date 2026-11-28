import type { Pack, Passage } from "@learning-os/schema";
import { db } from "@/data/db";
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
}

/** All the material of a course, or of everything on the device when `courseId` is null. Pinned library sources join it. */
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
  const sourceIds = courseId ? pinnedSourceIds : (await db.sources.where("status").equals("ready").primaryKeys()) as string[];
  for (const id of sourceIds) {
    const source = await db.sources.get(id);
    if (!source) continue;
    titles.set(id, source.title);
    passages.push(...(await db.passages.where("sourceId").equals(id).sortBy("ord")));
  }
  return restrictToPinned({ passages, titles, tokens: 0 }, pinnedSourceIds);
}

/**
 * A thread with pinned sources reads only those. A pin whose source is gone is ignored; if none of the pins is left the thread
 * reads everything again, instead of an empty course.
 */
export function restrictToPinned(material: CourseMaterial, pinned: readonly string[]): CourseMaterial {
  const live = new Set(pinned.filter((id) => material.titles.has(id)));
  const passages = live.size > 0 ? material.passages.filter((p) => live.has(p.sourceId)) : material.passages;
  const titles = live.size > 0 ? new Map([...material.titles].filter(([id]) => live.has(id))) : material.titles;
  return { passages, titles, tokens: passages.reduce((n, p) => n + p.tokens, 0) };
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

/** How long an outline may be: the device holds far less than the cloud. */
export const OUTLINE_CHARS = { device: 1200, cloud: 4000 } as const;

/**
 * The course as the tutor should know it (MD-511): its title, its units in order and each unit's concepts, and where the
 * learner is. Questions about the course itself ("what is this course about", "what comes next") are answered from this,
 * not from whichever passages a search happened to return.
 */
export function formatOutline(title: string, units: readonly OutlineUnit[], current: number | null, max: number): string {
  const head = `Course: ${title} (${units.length} ${units.length === 1 ? "unit" : "units"}).${current ? ` The learner is on unit ${current}.` : ""}`;
  const lines = units.map((u, i) => {
    const list = u.concepts.length ? `: ${u.concepts.join("; ")}` : "";
    return `${i + 1}. ${u.title}${u.built ? "" : " (not built yet; planned topics)"}${list}`;
  });
  const text = [head, ...lines].join("\n");
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/** The outline of a course on this device, or "" for the everything scope or a course with nothing in it yet. */
export async function courseOutline(courseId: string | null, max: number = OUTLINE_CHARS.cloud): Promise<string> {
  if (!courseId) return "";
  const row = await db.courses.get(courseId);
  if (!row) return "";
  const packs = (await db.packs.where("courseId").equals(courseId).toArray()).sort((a, b) => a.unitIndex - b.unitIndex);
  const conceptsOf = (pack: unknown) => ((pack as Pack | undefined)?.concepts ?? []).map((c) => c.title);
  const byPackId = new Map(packs.map((p) => [(p.pack as Pack | undefined)?.id ?? p.id, p]));
  const units: OutlineUnit[] = row.course?.units.length
    ? [...row.course.units]
        .sort((a, b) => a.order - b.order)
        .map((u) => {
          const pack = u.packId ? byPackId.get(u.packId) : undefined;
          return pack ? { title: u.title, built: true, concepts: conceptsOf(pack.pack) } : { title: u.title, built: false, concepts: u.topics.filter((t) => t.included !== false && !t.known).map((t) => t.title) };
        })
    : packs.map((p) => ({ title: p.title, built: true, concepts: conceptsOf(p.pack) }));
  if (units.length === 0) return "";
  return formatOutline(row.title, units, row.unitIndex || null, max);
}

/** Put a material's passages in the worker's index (replacing the same ids), so a question can be matched against them. */
export async function indexMaterial(material: CourseMaterial): Promise<void> {
  await bm25Retriever.index(material.passages);
}
