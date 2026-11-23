import { z } from "zod";
import type { AnyTool, Kernel } from "@learning-os/kernel";
import { dueCards, type PackState } from "@learning-os/learner-model";
import type { Pack } from "@learning-os/schema";
import { conceptRows } from "@/study/overview";
import { searchPack } from "@/study/packSearch";
import { fitNoteBody } from "@/notes/notes";

/**
 * The study coach's tools (MD-362). The model asks for them through function calling and the agent runner runs them here,
 * in the app, on this device. Two only read; the third, `save_to_library`, writes, and cannot do so without the learner:
 * its handler stops at `confirm` and writes only if that resolves true. That gate is code, not a request in the prompt.
 */

export const COACH_TOOL_NAMES = ["pack_lookup", "learner_progress", "save_to_library"] as const;

const DAY_MS = 86_400_000;
/** Characters of one passage returned to the model. */
const PASSAGE_CHARS = 700;

export function packLookupTool(pack: Pack, deps: { kernel?: Kernel | null } = {}): AnyTool {
  const titles = new Map(pack.concepts.map((c) => [c.id, c.title]));
  return {
    name: "pack_lookup",
    description:
      "Search this pack's passages, questions and worked examples for a topic or question. Returns the best matches with the concept each belongs to. Read only.",
    parameters: z.object({
      query: z.string().trim().min(1).max(200).describe("Words to look for, for example a concept name or a question."),
      limit: z.number().int().min(1).max(5).optional().describe("How many results to return. Default 3."),
    }),
    handler: async ({ query, limit }: { query: string; limit?: number }, ctx?: { signal?: AbortSignal }) => {
      // BM25 finds them in code; the model that re-ranks the best few is the on-device one when it can run (see `rerank` in the policy).
      const found = await searchPack(pack, query, {
        limit: limit ?? 3,
        kinds: ["passage", "question", "example"],
        kernel: deps.kernel,
        ...(ctx?.signal ? { signal: ctx.signal } : {}),
      });
      return {
        found: found.hits.length,
        ranked: found.rankedBy,
        results: found.hits.map(({ doc, score }) => ({
          // For a passage this is its id (`concept#n`); a question or example says what it is.
          passageId: doc.id,
          type: doc.kind,
          conceptId: doc.conceptId,
          concept: titles.get(doc.conceptId) ?? doc.label ?? "",
          text: doc.text.length > PASSAGE_CHARS ? `${doc.text.slice(0, PASSAGE_CHARS)} [cut]` : doc.text,
          score: Math.round(score * 100) / 100,
        })),
        ...(found.hits.length === 0 ? { note: "Nothing in the pack matches these words." } : {}),
      };
    },
  };
}

export interface ProgressSource {
  state(): PackState;
  now(): number;
}

export function learnerProgressTool(pack: Pack, source: ProgressSource): AnyTool {
  return {
    name: "learner_progress",
    description:
      "Read how well the learner knows each concept of this pack: mastery level (0 Unseen to 4 Mastered), how much of it has faded, when it was last seen, the next action, and how many review cards are due. Read only: it changes nothing.",
    parameters: z.object({}),
    handler: async () => {
      const now = source.now();
      const state = source.state();
      const rows = conceptRows(pack, state, now);
      const due = dueCards(state, now);
      const dueBy = new Map<string, number>();
      for (const card of due) dueBy.set(card.conceptId, (dueBy.get(card.conceptId) ?? 0) + 1);
      const titles = new Map(pack.concepts.map((c) => [c.id, c.title]));
      return {
        pack: pack.title,
        started: rows.some((r) => r.mastery.evidence.lastSeen !== null),
        cardsDue: due.length,
        concepts: rows.map((row) => ({
          conceptId: row.concept.id,
          concept: row.concept.title,
          level: row.mastery.level,
          levelName: row.mastery.levelName,
          retentionPercent: Math.round(row.mastery.retention * 100),
          lastSeenDaysAgo: row.mastery.evidence.lastSeen === null ? null : Math.max(0, Math.floor((now - row.mastery.evidence.lastSeen) / DAY_MS)),
          nextAction: row.action,
          cardsDue: dueBy.get(row.concept.id) ?? 0,
          waitingFor: row.blockedBy.map((id) => titles.get(id) ?? id),
        })),
      };
    },
  };
}

/** A note the coach offers to keep. Nothing is written until the learner says yes. */
export interface SaveProposal {
  title: string;
  body: string;
  conceptId?: string;
}

export interface SaveDeps {
  /** Show the learner the note and wait for their answer. Resolves false when they decline, leave, or stop the run. */
  confirm(proposal: SaveProposal, signal?: AbortSignal): Promise<boolean>;
  /** Write the confirmed note. Only called after `confirm` resolved true. */
  save(proposal: SaveProposal): Promise<void>;
}

/** The text a saved coach note starts with, so it reads as a draft in the notes list. */
export const draftNoteBody = (proposal: SaveProposal): string => fitNoteBody(`**Draft from the study coach: ${proposal.title.replace(/\s+/g, " ").trim()}**\n\n${proposal.body.trim()}`);

export function saveToLibraryTool(pack: Pick<Pack, "concepts">, deps: SaveDeps): AnyTool {
  const known = new Set(pack.concepts.map((c) => c.id));
  return {
    name: "save_to_library",
    description:
      "Offer to save a short study note to the learner's library as a draft. The learner is shown the note and must confirm; nothing is saved if they decline. Call it only when the learner asked to keep something.",
    parameters: z.object({
      title: z.string().trim().min(1).max(80).describe("A short title for the note."),
      body: z.string().trim().min(1).max(1500).describe("The note, in plain Markdown."),
      conceptId: z.string().optional().describe("The concept the note is about, when it is about one."),
    }),
    handler: async (args: SaveProposal, ctx: { signal?: AbortSignal }) => {
      const proposal: SaveProposal = { title: args.title, body: args.body, ...(args.conceptId && known.has(args.conceptId) ? { conceptId: args.conceptId } : {}) };
      const yes = await deps.confirm(proposal, ctx.signal);
      if (!yes || ctx.signal?.aborted) return { saved: false, reason: "The learner did not confirm, so nothing was saved." };
      await deps.save(proposal);
      return { saved: true, note: "Saved to the learner's library as a draft." };
    },
  };
}
