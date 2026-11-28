import { pauseFor, type AnyTool, type Kernel } from "@learning-os/kernel";
import { ProposalSchema, type Pack, type Passage, type Proposal } from "@learning-os/schema";
import { z } from "zod";
import { db, personalDb } from "@/data/db";
import { activeWorkspaceId } from "@/data/device";
import { normaliseUrl } from "@/features/library/lib/sources";
import { rerankingRetriever } from "@/features/library/lib/retriever";
import { indexMaterial, loadMaterial, type CourseMaterial } from "@/features/tutor/lib/material";
import { newDraftId } from "./courseDraft";
import { hostOf, type RefRegistry } from "./refs";
import { partsOf, readPage, searchWeb } from "./web";

/** What the agent may look at: one course (else everything of the learner's own), some pinned sources, and the web. */
export interface AgentScope {
  courseId?: string | null;
  sourceIds?: readonly string[];
  /** "auto": the agent searches the web when your material does not cover the question or it is about recent things. */
  web: "auto" | "off";
}

export interface ToolContext {
  scope: AgentScope;
  refs: RefRegistry;
  /** For the device rerank of library hits; null runs plain BM25. */
  kernel: Kernel | null;
  /** Google's Search suggestions for a web search the agent ran: shown with the answer (a grounding requirement). */
  onSearchEntry: (html: string) => void;
  /** The agent asked to open a page in the app. The screen navigates when the answer is done. */
  onOpen: (route: string, label: string) => void;
}

const id = () => crypto.randomUUID().replaceAll("-", "").slice(0, 16);

/**
 * A card for the learner, checked against the schema it is saved with first: one that does not fit (an address too long,
 * a course too big) goes back to the model as an error it can fix, instead of being dropped after it said a card is waiting.
 */
function propose(proposal: Proposal, status?: string) {
  const parsed = ProposalSchema.safeParse(proposal);
  if (!parsed.success) return { error: `That card could not be made: ${parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ")}. Fix it and propose again.` };
  return pauseFor(parsed.data, status ? { status } : undefined);
}
const clip = (text: string, n: number) => (text.length > n ? `${text.slice(0, n)}…` : text);

/** Pages the agent may open: study, a course, a unit's parts, and the main screens. Anything else is refused. */
const OPENABLE =
  /^\/(?:|library|notes|tutor|snap|settings|lab|study|study\/progress|course\/new|course\/[A-Za-z0-9_-]{1,64}(?:\/tutor|\/audio)?|study\/[A-Za-z0-9_-]{1,64}(?:\/(?:practice|cards|listen|map|learn\/[A-Za-z0-9_.-]{1,80}))?)$/;
export const isOpenable = (route: string): boolean => OPENABLE.test(route);

const words = (s: string) =>
  s
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 2);

export function createStudyTools(ctx: ToolContext): AnyTool[] {
  let material: Promise<CourseMaterial> | null = null;
  const loadScope = () => {
    material ??= (async () => {
      const m = await loadMaterial(ctx.scope.courseId ?? null, ctx.scope.sourceIds ?? []);
      await indexMaterial(m);
      return m;
    })();
    return material;
  };
  const pages = new Map<string, Promise<{ title: string; parts: string[] }>>();

  const tools: AnyTool[] = [
    {
      name: "list_library",
      description:
        "List what the learner has: their courses (with units, each unit's status and pack id), library sources (kind, title, passage count) and how many notes. Use it for 'what have I added', to find a course or unit by name, and before opening or building a unit.",
      parameters: z.object({}),
      handler: async () => {
        const courses = await db.courses.orderBy("updatedAt").reverse().limit(30).toArray();
        const packs = await db.packs.toArray();
        const sources = await db.sources.orderBy("createdAt").reverse().limit(60).toArray();
        const notes = await personalDb.notes.count();
        return {
          courses: courses.map((c) => ({
            courseId: c.id,
            title: c.title,
            units: c.course
              ? c.course.units.map((u, i) => ({ n: i + 1, unitId: u.id, title: u.title, status: u.status, packId: u.packId ?? null, topics: u.topics.length }))
              : packs.filter((p) => p.courseId === c.id).sort((a, b) => a.unitIndex - b.unitIndex).map((p) => ({ n: p.unitIndex, title: p.title, status: "ready", packId: p.id })),
          })),
          sources: sources.map((s) => ({ sourceId: s.id, kind: s.kind, title: s.title, status: s.status, passages: s.passageCount, ...(s.url ? { url: s.url } : {}), ...(s.digest ? { about: clip(s.digest, 200) } : {}) })),
          notes,
        };
      },
    },
    {
      name: "search_library",
      description:
        "Keyword search over the learner's own material: their built units, library sources and notes. Returns passages labelled P1, P2… to cite. Call it more than once with different wordings (synonyms, the key term alone) when the first search misses.",
      parameters: z.object({ query: z.string().min(1).max(200), courseId: z.string().max(80).optional() }),
      handler: async ({ query, courseId }: { query: string; courseId?: string }) => {
        const m = courseId && courseId !== ctx.scope.courseId ? await loadMaterial(courseId).then(async (x) => (await indexMaterial(x), x)) : await loadScope();
        const scopeIds = [...m.titles.keys()];
        const hits = scopeIds.length ? await rerankingRetriever(ctx.kernel, m.vocabulary).search(query, { k: 8, scope: { sourceIds: scopeIds } }) : [];
        const passages = hits.map((h) => h.passage as Passage);
        const results = passages.map((p) => {
          const title = m.titles.get(p.sourceId) ?? "Source";
          return { label: ctx.refs.passage({ passageId: p.id, sourceId: p.sourceId, title, quote: p.text.slice(0, 200) }), from: title, ...(p.anchor ? { section: p.anchor } : {}), text: clip(p.text, 1400) };
        });
        const terms = words(query);
        // Personal notes are searched only in the personal workspace: in a group workspace's threads their quotes would be
        // saved outside the personal database (claim notes-private).
        const notes = terms.length && activeWorkspaceId() === null
          ? (await personalDb.notes.toArray())
              .map((n) => ({ n, score: terms.filter((t) => `${n.text} ${n.quote ?? ""} ${n.conceptTitle ?? ""}`.toLowerCase().includes(t)).length }))
              .filter((x) => x.score >= Math.min(2, terms.length))
              .sort((a, b) => b.score - a.score)
              .slice(0, 3)
              .map(({ n }) => {
                const title = `Note${n.conceptTitle ? `: ${n.conceptTitle}` : ""}`;
                const text = [n.quote, n.text].filter(Boolean).join("\n");
                return { label: ctx.refs.passage({ passageId: n.id, sourceId: n.id, title, quote: text.slice(0, 200) }), from: title, text: clip(text, 1000) };
              })
          : [];
        return { query, results: [...results, ...notes], ...(results.length + notes.length === 0 ? { note: "Nothing matched. Try other words, or the web." } : {}) };
      },
    },
    {
      name: "read_source",
      description: "Read the full stored text of one library source, part by part (part 1 first). Use it when search hits are not enough, or to summarise a whole source.",
      parameters: z.object({ sourceId: z.string().min(1).max(80), part: z.number().int().min(1).max(200).optional() }),
      handler: async ({ sourceId, part = 1 }: { sourceId: string; part?: number }) => {
        const source = await db.sources.get(sourceId);
        if (!source) return { error: "No source with that id. Call list_library for ids; units are read with read_unit." };
        const text = (await db.passages.where("sourceId").equals(sourceId).sortBy("ord")).map((p) => p.text).join("\n\n");
        const all = partsOf(text);
        const n = Math.min(part, all.length);
        const label = ctx.refs.passage({ passageId: `${sourceId}#part${n}`, sourceId, title: source.title, quote: (all[n - 1] ?? "").slice(0, 200) });
        return { label, title: source.title, kind: source.kind, ...(source.url ? { url: source.url } : {}), ...(source.digest ? { about: source.digest } : {}), part: n, parts: all.length, text: all[n - 1] ?? "" };
      },
    },
    {
      name: "read_unit",
      description: "Read a built unit (by pack id from list_library): without conceptId, its concepts with summaries; with conceptId, that concept's full explanation, key points and practice questions.",
      parameters: z.object({ packId: z.string().min(1).max(80), conceptId: z.string().max(80).optional() }),
      handler: async ({ packId, conceptId }: { packId: string; conceptId?: string }) => {
        const row = await db.packs.get(packId);
        const pack = row?.pack as Pack | undefined;
        if (!row || !pack?.concepts) return { error: "No built unit with that pack id. Call list_library: units that are not built have no pack id." };
        if (!conceptId) {
          return {
            unit: row.title,
            concepts: pack.concepts.map((c) => ({ conceptId: c.id, title: c.title, label: ctx.refs.passage({ passageId: `${packId}#${c.id}`, sourceId: packId, title: `${row.title}: ${c.title}`, quote: c.summary.slice(0, 200) }), summary: clip(c.summary, 400) })),
          };
        }
        const c = pack.concepts.find((x) => x.id === conceptId);
        if (!c) return { error: "No concept with that id in this unit." };
        const label = ctx.refs.passage({ passageId: `${packId}#${c.id}`, sourceId: packId, title: `${row.title}: ${c.title}`, quote: c.summary.slice(0, 200) });
        const questions = (pack.questions ?? []).filter((q) => q.conceptIds.includes(c.id)).slice(0, 5).map((q) => clip(q.stem, 300));
        return { label, unit: row.title, title: c.title, summary: c.summary, explanation: clip(c.explanations.standard, 6000), keyPoints: c.keyPoints ?? [], questions };
      },
    },
    {
      name: "learner_state",
      description: "How the learner is doing: weak concepts, flashcards due and where they are, per course.",
      parameters: z.object({ courseId: z.string().max(80).optional() }),
      handler: async ({ courseId }: { courseId?: string }) => {
        const rows = courseId ? [await db.courses.get(courseId)].filter((r) => r !== undefined) : await db.courses.orderBy("updatedAt").reverse().limit(10).toArray();
        return { courses: rows.map((c) => ({ courseId: c.id, title: c.title, currentUnit: `${c.unitIndex} of ${c.unitCount}: ${c.unitTitle}`, weakConcepts: c.weakConcepts.slice(0, 10), cardsDue: c.cardsDue, lastStudied: new Date(c.updatedAt).toDateString() })) };
      },
    },
    {
      name: "open",
      description:
        "Open a page in the app for the learner, for requests like 'quiz me on unit 2' or 'take me to my notes'. Routes: /study/{packId}/practice, /study/{packId}/cards, /study/{packId}/listen, /study/{packId}, /course/{courseId}, /course/{courseId}/tutor, /course/new, /library, /notes, /tutor, /snap, /study.",
      parameters: z.object({ route: z.string().min(1).max(200), label: z.string().min(1).max(80).describe("What it opens, in a few words: 'Unit 2 practice'") }),
      handler: async ({ route, label }: { route: string; label: string }) => {
        if (!isOpenable(route)) return { error: "That route is not one the app has. Use a route from the list, with ids from list_library." };
        const pack = /^\/study\/([^/]+)/.exec(route)?.[1];
        if (pack && pack !== "progress" && !(await db.packs.get(pack))) return { error: "That unit is not built yet, so it cannot be opened. Offer to build it." };
        const course = /^\/course\/([^/]+)/.exec(route)?.[1];
        if (course && course !== "new" && !(await db.courses.get(course))) return { error: "No course with that id." };
        ctx.onOpen(route, label);
        return { opened: route, note: "It opens when you finish. Say what you opened in one short line." };
      },
    },
    {
      name: "propose_source",
      final: true,
      description: "Propose adding a web page (url) or a web search (query) to the learner's library. Shown as a card they approve; nothing is added until they do. Propose several at once for 'find sources about X'.",
      parameters: z.object({
        title: z.string().min(1).max(200).describe("What the page is, with its site: 'RAG survey (arXiv)', not just the domain"),
        url: z.string().max(2000).optional(),
        query: z.string().max(300).optional(),
        why: z.string().max(300).optional().describe("One line on why it is worth adding"),
      }),
      handler: async (args: { title: string; url?: string; query?: string; why?: string }) => {
        const url = args.url ? normaliseUrl(args.url) : null;
        if (!url && !args.query?.trim()) return { error: "Give a url or a query." };
        const proposal: Proposal = { id: id(), kind: "source", outcome: "pending", title: args.title, ...(url ? { url } : { query: args.query!.trim() }), ...(args.why ? { why: args.why } : {}) };
        return propose(proposal, "Shown to the learner as a card to add. You may propose more in this turn; then stop.");
      },
    },
    {
      name: "propose_note",
      final: true,
      description: "Propose a note for the learner's personal notes: a title and Markdown body, citing [P#]/[W#] where it rests on them. Shown as an editable card; saved only when they approve.",
      parameters: z.object({ title: z.string().min(1).max(200), markdown: z.string().min(1).max(20_000), courseId: z.string().max(80).optional() }),
      handler: async ({ title, markdown, courseId }: { title: string; markdown: string; courseId?: string }) => {
        const proposal: Proposal = { id: id(), kind: "note", outcome: "pending", title, markdown, ...(courseId && (await db.courses.get(courseId)) ? { courseId } : {}) };
        return propose(proposal);
      },
    },
    {
      name: "propose_course",
      final: true,
      description:
        "Propose a new course for a goal: units in order, each with its topics. Research it first (web_search, read_url) so it is current. One call is one course: when the goal names several subjects, call it once per subject in the same turn. Opens in New course for the learner to review; nothing is built until they do.",
      parameters: z.object({
        title: z.string().min(1).max(120),
        goal: z.string().min(1).max(500),
        level: z.string().min(1).max(40),
        units: z.array(z.object({ title: z.string().min(1).max(120), topics: z.array(z.string().min(1).max(120)).min(1).max(40) })).min(1).max(60),
      }),
      handler: async (args: { title: string; goal: string; level: string; units: { title: string; topics: string[] }[] }) => {
        const proposal: Proposal = { id: id(), kind: "course", outcome: "pending", title: args.title, goal: args.goal, level: args.level, units: args.units, draftId: newDraftId() };
        return propose(proposal);
      },
    },
    {
      name: "propose_build",
      final: true,
      description: "Propose building units of one of the learner's courses (ids from list_library). Shown as a card; builds start only when they approve.",
      parameters: z.object({ courseId: z.string().min(1).max(80), unitIds: z.array(z.string().min(1).max(80)).min(1).max(60) }),
      handler: async ({ courseId, unitIds }: { courseId: string; unitIds: string[] }) => {
        const row = await db.courses.get(courseId);
        if (!row?.course) return { error: "No course with that id that has units to build." };
        const units = row.course.units.filter((u) => unitIds.includes(u.id) && u.status !== "ready" && u.status !== "building" && u.status !== "queued");
        if (units.length === 0) return { error: "Those units are already built or building." };
        const proposal: Proposal = { id: id(), kind: "build", outcome: "pending", courseId, courseTitle: row.title, unitIds: units.map((u) => u.id), unitTitles: units.map((u) => u.title) };
        return propose(proposal);
      },
    },
  ];

  if (ctx.scope.web !== "off") {
    tools.push(
      {
        name: "web_search",
        description: "Search the web (Google Search). Use it for anything recent (versions, releases, news, prices), anything the learner's material does not cover, and to find pages to read or propose. Returns a summary and pages labelled W1, W2… to cite.",
        parameters: z.object({ query: z.string().min(1).max(300) }),
        handler: async ({ query }: { query: string }, { signal }) => {
          const result = await searchWeb(query, signal);
          if (result.searchEntryPoint) ctx.onSearchEntry(result.searchEntryPoint);
          return {
            summary: result.answer,
            pages: result.sources.flatMap((s) => {
              const label = ctx.refs.web({ url: s.uri, title: s.title });
              return label ? [{ label, title: s.title ?? hostOf(s.uri), url: s.uri }] : [];
            }),
          };
        },
      },
      {
        name: "read_url",
        description: "Read one web page in full, part by part (part 1 first): its sections, facts and steps. Use it for a link the learner gave, or to go deeper than a search summary.",
        parameters: z.object({ url: z.string().min(1).max(2000), part: z.number().int().min(1).max(50).optional() }),
        handler: async ({ url: raw, part = 1 }: { url: string; part?: number }, { signal }) => {
          const url = normaliseUrl(raw);
          if (!url) return { error: "That is not a web address." };
          let read = pages.get(url);
          if (!read) {
            read = readPage(url, signal).then((p) => ({ title: p.title, parts: partsOf(p.text) }));
            pages.set(url, read);
            read.catch(() => pages.delete(url));
          }
          const page = await read;
          const n = Math.min(part, page.parts.length);
          const label = ctx.refs.web({ url, title: page.title });
          return { label, title: page.title, url, part: n, parts: page.parts.length, text: page.parts[n - 1] ?? "" };
        },
      },
    );
  }
  return tools;
}
