import { z } from "zod";
import { EntityId } from "./ids";

export const PACK_SCHEMA_VERSION = 1;

/** Largest payload stored in one Firestore chunk document (limit is 1 MiB per document). */
export const CHUNK_MAX_BYTES = 900 * 1024;

/** A hint ladder never has more than this many hints. */
export const MAX_HINTS = 3;

const Id = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/, "lowercase id");

export const ConceptSchema = z.object({
  id: Id,
  title: z.string().min(1),
  summary: z.string().min(1),
  prerequisites: z.array(Id).default([]),
  /** What a learner should be able to say about the concept, one short statement each. Teach-back checks an explanation against these. Packs built before they existed have none, and teach-back derives them from the text. */
  keyPoints: z.array(z.string().min(1)).max(8).optional(),
  /**
   * Words a learner might search with, written when the cloud builds the unit, so a paraphrased question finds this concept
   * offline with no model call: questions this concept answers, and other names or phrasings for it. Indexed with the
   * concept's passages. Packs built before they existed have none.
   */
  searchTerms: z
    .object({
      questions: z.array(z.string().min(1).max(200)).max(8).default([]),
      alsoCalled: z.array(z.string().min(1).max(80)).max(8).default([]),
    })
    .optional(),
  explanations: z.object({
    simple: z.string().min(1),
    standard: z.string().min(1),
    deep: z.string().min(1),
  }),
  sourceRefs: z.array(z.object({ sourceId: z.string(), page: z.number().int().positive().optional() })).default([]),
});
export type Concept = z.infer<typeof ConceptSchema>;

export const RubricSchema = z.object({
  criteria: z
    .array(z.object({ id: Id, description: z.string().min(1), marks: z.number().positive() }))
    .min(1),
});

export const QuestionSchema = z
  .object({
    id: Id,
    conceptIds: z.array(Id).min(1),
    type: z.enum(["mcq", "short", "numeric", "long"]),
    stem: z.string().min(1),
    options: z.array(z.string().min(1)).optional(),
    answer: z.string().min(1),
    hintLadder: z.array(z.string().min(1)).max(MAX_HINTS).default([]),
    rubric: RubricSchema.optional(),
  })
  .superRefine((q, ctx) => {
    if (q.type === "mcq") {
      if (!q.options || q.options.length < 2) {
        ctx.addIssue({ code: "custom", path: ["options"], message: "mcq needs at least two options" });
      } else if (!q.options.includes(q.answer)) {
        ctx.addIssue({ code: "custom", path: ["answer"], message: "mcq answer must be one of the options" });
      }
    }
    if ((q.type === "short" || q.type === "long") && !q.rubric) {
      ctx.addIssue({ code: "custom", path: ["rubric"], message: "written questions need a rubric" });
    }
  });
export type Question = z.infer<typeof QuestionSchema>;

export const DiagramSchema = z.object({
  id: Id,
  conceptId: Id,
  format: z.enum(["svg", "mermaid", "image"]),
  /** The drawing as code, or for `image` the https address of a freely licensed picture. */
  content: z.string().min(1),
  alt: z.string().min(1),
  /** Who made an `image` and under which licence (shown with it): Wikimedia Commons pictures are CC0, public domain, CC BY or CC BY-SA. */
  credit: z
    .strictObject({
      author: z.string().min(1).max(200),
      license: z.string().min(1).max(80),
      licenseUrl: z.string().url().max(300).optional(),
      source: z.string().url().max(500),
    })
    .optional(),
});
export type Diagram = z.infer<typeof DiagramSchema>;

export const WorkedExampleSchema = z.object({
  id: Id,
  conceptIds: z.array(Id).min(1),
  problem: z.string().min(1),
  steps: z.array(z.string().min(1)).min(1),
});

function duplicates(ids: string[]): string[] {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const id of ids) (seen.has(id) ? dup : seen).add(id);
  return [...dup];
}

export const PackSchema = z
  .object({
    schemaVersion: z.literal(PACK_SCHEMA_VERSION),
    id: Id,
    title: z.string().min(1),
    subjectProfile: z.string().min(1),
    /** What the learner is studying, in their own words ("Contract law"). Absent on packs built before it existed. */
    subject: z.string().min(1).max(80).optional(),
    level: z.string().min(1),
    language: z.string().min(2),
    concepts: z.array(ConceptSchema).min(1),
    questions: z.array(QuestionSchema).default([]),
    workedExamples: z.array(WorkedExampleSchema).default([]),
    diagrams: z.array(DiagramSchema).default([]),
    /** Where the content was written: the cloud builder (also what a pack without this field is) or a small on-device model. */
    builtOn: z.enum(["cloud", "device"]).optional(),
    /** The course and unit this pack was built for (the rebuild's course model). Packs built before it have neither. */
    courseId: EntityId.optional(),
    unitId: EntityId.optional(),
    /**
     * A partial pack, saved while its unit is still building (or after the build was stopped): `concepts` are the finished
     * ones and `pending` names the concepts still to be written. Absent on a finished pack.
     */
    partial: z.strictObject({ pending: z.array(z.strictObject({ title: z.string().min(1).max(200) })).max(200) }).optional(),
  })
  .superRefine((pack, ctx) => {
    const conceptIds = new Set(pack.concepts.map((c) => c.id));
    for (const d of duplicates(pack.concepts.map((c) => c.id))) {
      ctx.addIssue({ code: "custom", path: ["concepts"], message: `duplicate concept id ${d}` });
    }
    for (const d of duplicates(pack.questions.map((q) => q.id))) {
      ctx.addIssue({ code: "custom", path: ["questions"], message: `duplicate question id ${d}` });
    }
    const check = (ids: string[], path: (string | number)[]) => {
      for (const id of ids) {
        if (!conceptIds.has(id)) ctx.addIssue({ code: "custom", path, message: `unknown concept ${id}` });
      }
    };
    pack.concepts.forEach((c, i) => check(c.prerequisites, ["concepts", i, "prerequisites"]));
    pack.questions.forEach((q, i) => check(q.conceptIds, ["questions", i, "conceptIds"]));
    pack.workedExamples.forEach((w, i) => check(w.conceptIds, ["workedExamples", i, "conceptIds"]));
    pack.diagrams.forEach((d, i) => check([d.conceptId], ["diagrams", i, "conceptId"]));
  });
export type Pack = z.infer<typeof PackSchema>;

export type ChunkKind = "concepts" | "questions" | "workedExamples" | "diagrams";
export interface PackChunk {
  kind: ChunkKind;
  index: number;
  items: unknown[];
  bytes: number;
}

const encoder = new TextEncoder();
const byteLength = (value: unknown) => encoder.encode(JSON.stringify(value)).length;

/** Split a list into groups whose JSON size stays within `maxBytes`. */
export function chunkItems<T>(items: T[], maxBytes = CHUNK_MAX_BYTES): { items: T[]; bytes: number }[] {
  const chunks: { items: T[]; bytes: number }[] = [];
  let current: T[] = [];
  let size = 2; // "[]"
  for (const item of items) {
    const itemBytes = byteLength(item) + 1; // comma
    if (itemBytes + 2 > maxBytes) {
      throw new Error(`A single item of ${itemBytes} bytes exceeds the chunk limit of ${maxBytes} bytes`);
    }
    if (current.length > 0 && size + itemBytes > maxBytes) {
      chunks.push({ items: current, bytes: size });
      current = [];
      size = 2;
    }
    current.push(item);
    size += itemBytes;
  }
  if (current.length > 0) chunks.push({ items: current, bytes: size });
  return chunks;
}

/** Split a pack into storable chunks, each within the Firestore document limit. */
export function chunkPack(pack: Pack, maxBytes = CHUNK_MAX_BYTES): PackChunk[] {
  const kinds: ChunkKind[] = ["concepts", "questions", "workedExamples", "diagrams"];
  return kinds.flatMap((kind) =>
    chunkItems(pack[kind] as unknown[], maxBytes).map((c, index) => ({ kind, index, ...c })),
  );
}

/** Rebuild the list sections of a pack from its chunks, in order. */
export function assembleChunks(chunks: PackChunk[]): Record<ChunkKind, unknown[]> {
  const out: Record<ChunkKind, unknown[]> = { concepts: [], questions: [], workedExamples: [], diagrams: [] };
  for (const chunk of [...chunks].sort((a, b) => a.index - b.index)) out[chunk.kind].push(...chunk.items);
  return out;
}
