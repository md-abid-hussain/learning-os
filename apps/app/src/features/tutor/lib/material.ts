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
  return { passages, titles, tokens: passages.reduce((n, p) => n + p.tokens, 0) };
}

/** Put a material's passages in the worker's index (replacing the same ids), so a question can be matched against them. */
export async function indexMaterial(material: CourseMaterial): Promise<void> {
  await bm25Retriever.index(material.passages);
}
