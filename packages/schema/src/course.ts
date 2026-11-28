import { z } from "zod";
import { EntityId } from "./ids";
import { VisualBlockSchema, MAX_BLOCKS_PER_MESSAGE } from "./visual";

/**
 * The rebuild's records (architecture.md sections 3.1, 4 and 5): Course, Unit, Source, Passage, Thread, Message, Citation
 * and Job. These are the shapes the app, the jobs runtime and the retriever code against. They are not Firestore documents
 * yet: the document schemas and the rules for courses, sources, chunks and threads belong to the rules package (P12), which
 * wraps these. Nothing here changes `firestore.rules` or the existing document schemas.
 */

export const COURSE_LIMITS = {
  title: 120,
  units: 60,
  topicsPerUnit: 40,
  exams: 20,
  passageTextMax: 4000,
  quote: 300,
  threadMessages: 500,
  messageText: 20_000,
  digest: 1200,
} as const;

const Title = z.string().min(1).max(COURSE_LIMITS.title);
const Millis = z.number().int().nonnegative();

// ------------------------------------------------------------------------------------------------ course and unit

/** `stopped`: the learner cancelled a build; what it finished is kept (the checkpoint, and a partial pack) until they resume or discard it. */
export const UNIT_STATUSES = ["outline", "queued", "building", "ready", "failed", "stopped"] as const;
export const UnitStatusSchema = z.enum(UNIT_STATUSES);
export type UnitStatus = z.infer<typeof UnitStatusSchema>;

/**
 * One topic of a unit. Absent `included` means included (courses made before the topic picker). A topic the learner marks
 * `known` is left out of the build and of practice. `catalogKey` is the shared catalog key (ADR-011) the topic was matched to.
 */
export const UnitTopicSchema = z.strictObject({
  id: EntityId,
  title: Title,
  included: z.boolean().optional(),
  known: z.boolean().optional(),
  catalogKey: z.string().regex(/^[a-z0-9~-]{1,400}$/).optional(),
});
export type UnitTopic = z.infer<typeof UnitTopicSchema>;

/** The topics a build writes: included and not already known. */
export const topicsToBuild = (topics: readonly UnitTopic[]): UnitTopic[] => topics.filter((t) => t.included !== false && !t.known);

export const UnitSchema = z.strictObject({
  id: EntityId,
  title: Title,
  order: z.number().int().nonnegative(),
  weeks: z.string().max(40).optional(),
  /** Estimated hours of study, when the course was drafted from a goal. */
  hours: z.number().min(0).max(500).optional(),
  topics: z.array(UnitTopicSchema).max(COURSE_LIMITS.topicsPerUnit).default([]),
  /** The pack this unit built into, once it has. */
  packId: EntityId.optional(),
  status: UnitStatusSchema.default("outline"),
  /** Relative weight in an exam, for the study queue. */
  weight: z.number().min(0).max(100).optional(),
  /** Why the last build failed, in words. */
  error: z.string().max(300).optional(),
  /** Concepts the last unfinished build had ready when it stopped ("Stopped: 8 of 17 ready"). */
  readyConcepts: z.number().int().nonnegative().max(500).optional(),
  /** This unit's own diagram choice, over the course's (`buildPrefs.diagrams`). Absent means the course's. */
  diagrams: z.enum(["auto", "off"]).optional(),
});
export type Unit = z.infer<typeof UnitSchema>;

/**
 * Where units build. Units always build in the cloud, once (the Kernel still runs each step where its policy says), so every
 * stored value reads as "cloud". "device" and "mix" are kept only so courses saved before stay readable: nothing ever honoured
 * them, and the device pack builder they pointed at was never wired to a screen (removed, MD-502 audit).
 */
export const BUILD_WHERE = ["cloud", "device", "mix"] as const;
/** Course kinds the learner can pick; each maps onto subject profiles (`features/course/lib/build.ts`). */
export const COURSE_KINDS = ["concepts", "coding", "maths-science", "languages", "hands-on"] as const;
export type CourseKind = (typeof COURSE_KINDS)[number];
export const BuildPrefsSchema = z.strictObject({
  where: z
    .enum(BUILD_WHERE)
    .default("cloud")
    .transform((): "cloud" => "cloud"),
  /** Build each unit as soon as the outline is approved. */
  auto: z.boolean().default(true),
  /** Add web sources to each unit (the user's switch). */
  enrichWithWeb: z.boolean().default(false),
  /**
   * What kind of course it is, which sets how a unit is built (its subject profile: question mix, numeric checks, tone).
   * Absent: guessed from the course's words, as before.
   */
  kind: z.enum(COURSE_KINDS).optional(),
  /** Drawn diagrams: "auto" lets the visual plan decide (at most 3 a unit, most concepts none); "off" draws none. Absent means auto. */
  diagrams: z.enum(["auto", "off"]).optional(),
  /** Reuse freely licensed pictures from the web (Wikimedia Commons, then Openverse) where a picture helps. Absent means on. */
  freePictures: z.boolean().optional(),
});
export type BuildPrefs = z.infer<typeof BuildPrefsSchema>;

export const CourseSchema = z
  .strictObject({
    id: EntityId,
    title: Title,
    term: z.string().max(60).optional(),
    /** The language the course is taught in (a BCP-47 base code, "hi"). Absent means English. Units are built, and the tutor answers, in it. */
    language: z.string().regex(/^[a-z]{2,3}$/).optional(),
    /** The field in a few words ("Software testing"): the shared catalog groups topics by it. Absent means the course title. */
    subject: z.string().min(1).max(80).optional(),
    /** The learner's level for this course: the shared catalog (ADR-011) keys topics by it. Absent means beginner. */
    level: z.enum(["beginner", "intermediate", "advanced"]).optional(),
    units: z.array(UnitSchema).max(COURSE_LIMITS.units),
    exams: z.array(z.strictObject({ unitIds: z.array(EntityId).min(1).max(COURSE_LIMITS.units), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), label: z.string().max(80).optional() })).max(COURSE_LIMITS.exams).default([]),
    /** A `flow` visual block of units and prerequisites. */
    roadmap: VisualBlockSchema.optional(),
    buildPrefs: BuildPrefsSchema.default({ where: "cloud", auto: true, enrichWithWeb: false }),
    createdFromSourceId: EntityId.optional(),
    createdAt: Millis,
    updatedAt: Millis,
  })
  .superRefine((c, ctx) => {
    const ids = new Set<string>();
    for (const [i, u] of c.units.entries()) {
      if (ids.has(u.id)) ctx.addIssue({ code: "custom", message: `duplicate unit id ${u.id}`, path: ["units", i, "id"] });
      ids.add(u.id);
    }
    for (const [i, e] of c.exams.entries()) {
      for (const id of e.unitIds) if (!ids.has(id)) ctx.addIssue({ code: "custom", message: `exam refers to unknown unit ${id}`, path: ["exams", i, "unitIds"] });
    }
    if (c.roadmap && c.roadmap.type !== "flow") ctx.addIssue({ code: "custom", message: "the roadmap is a flow block", path: ["roadmap"] });
  });
export type Course = z.infer<typeof CourseSchema>;

// ------------------------------------------------------------------------------------------------ source and passage

export const SOURCE_ITEM_KINDS = ["file", "url", "search", "capture", "note", "syllabus"] as const;
export const SourceKindSchema = z.enum(SOURCE_ITEM_KINDS);
export type SourceKind = z.infer<typeof SourceKindSchema>;

/** A thing the learner (or a search) brought in: its text becomes passages. */
export const SourceSchema = z.strictObject({
  id: EntityId,
  kind: SourceKindSchema,
  title: z.string().min(1).max(200),
  /** An http(s) address for `url`, `search` and `capture`; never a javascript: or data: address. */
  url: z.string().max(2000).refine((u) => /^https?:\/\//i.test(u), "http or https only").optional(),
  courseId: EntityId.optional(),
  /** Three lines on what the source is, written by `source.digest`. */
  digest: z.string().max(COURSE_LIMITS.digest).optional(),
  keyTerms: z.array(z.string().max(60)).max(20).default([]),
  /** For `search`: the grounded answer's sources, so the entry can show them. */
  grounding: z.array(z.strictObject({ uri: z.string().max(2000).refine((u) => /^https?:\/\//i.test(u), "http or https only"), title: z.string().max(200).optional() })).max(30).optional(),
  /** For `search`: Google's own "Search suggestions" markup for the grounded answer, kept as given (shown in a sandboxed frame). */
  searchEntry: z.string().max(8000).optional(),
  passageCount: z.number().int().nonnegative().default(0),
  /** `ready` once its passages are stored and indexed. */
  status: z.enum(["pending", "ready", "failed"]).default("pending"),
  createdAt: Millis,
});
export type Source = z.infer<typeof SourceSchema>;

/** About 120 to 200 words of a source, with a stable id (source id plus content hash). */
export const PassageSchema = z.strictObject({
  id: EntityId,
  sourceId: EntityId,
  ord: z.number().int().nonnegative(),
  text: z.string().min(1).max(COURSE_LIMITS.passageTextMax),
  /** Where it came from in the source: a page number, a heading, a timestamp. */
  anchor: z.string().max(200).optional(),
  tokens: z.number().int().positive(),
});
export type Passage = z.infer<typeof PassageSchema>;

// ------------------------------------------------------------------------------------------------ citation, message, thread

/** A reference from an answer to a passage the prompt carried, or (for a web answer) to a grounded source. */
export const CitationSchema = z.strictObject({
  passageId: EntityId,
  sourceId: EntityId,
  quote: z.string().max(COURSE_LIMITS.quote),
  /** Only for web answers, and only from `groundingSupports`; never from model text. */
  webUrl: z.string().max(2000).refine((u) => /^https:\/\//i.test(u), "https only").optional(),
});
export type Citation = z.infer<typeof CitationSchema>;

/** Dropping every citation whose passage was not sent. `partlyUnverified` when some were dropped or the counts differ. */
export function verifyCitations<C extends { passageId: string }>(citations: readonly C[], sentPassageIds: Iterable<string>, claimCount?: number): { citations: C[]; partlyUnverified: boolean } {
  const sent = new Set(sentPassageIds);
  const kept = citations.filter((c) => sent.has(c.passageId));
  const dropped = kept.length !== citations.length;
  return { citations: kept, partlyUnverified: dropped || (claimCount !== undefined && claimCount !== kept.length) };
}

export const TUTOR_MODES = ["guide", "explain", "quiz", "check"] as const;
export const TutorModeSchema = z.enum(TUTOR_MODES);

/** What the answer's route chip shows ("used 6 passages from Operating Systems"); a small subset of the Kernel's trace. */
export const TraceLiteSchema = z.strictObject({
  target: z.enum(["device", "cloud"]),
  reason: z.string().max(60),
  passageCount: z.number().int().nonnegative().optional(),
  sourceTitles: z.array(z.string().max(120)).max(10).optional(),
  latencyMs: z.number().nonnegative().optional(),
});
export type TraceLite = z.infer<typeof TraceLiteSchema>;

// ------------------------------------------------------------------------------------------------ study agent (plan 3.3)

/** Where a saved conversation was asked: each screen lists its own recent threads. Absent on older rows means "tutor". */
export const THREAD_SURFACES = ["tutor", "library", "omnibar", "notes", "course", "snap"] as const;
export const ThreadSurfaceSchema = z.enum(THREAD_SURFACES);
export type ThreadSurface = z.infer<typeof ThreadSurfaceSchema>;

/** One step the agent took for an answer, as the footer shows it ("Searched the web: 5 pages"). */
export const AgentStepLiteSchema = z.strictObject({
  tool: z.string().max(64),
  label: z.string().max(200),
  outcome: z.enum(["ok", "error", "refused"]),
});
export type AgentStepLite = z.infer<typeof AgentStepLiteSchema>;

const HttpsUrl = z.string().max(2000).refine((u) => /^https?:\/\//i.test(u), "http or https only");

/** A citation an agent answer may carry: `P#` for the learner's own material, `W#` for a web page. Only labels the tools returned are kept. */
export const AgentRefSchema = z.strictObject({
  label: z.string().regex(/^[PW]\d{1,3}$/),
  title: z.string().max(200),
  /** A library source or a unit pack, for `P#`. */
  sourceId: z.string().max(80).optional(),
  passageId: z.string().max(120).optional(),
  url: HttpsUrl.optional(),
  quote: z.string().max(COURSE_LIMITS.quote).optional(),
});
export type AgentRef = z.infer<typeof AgentRefSchema>;

export const PROPOSAL_OUTCOMES = ["pending", "approved", "edited", "dismissed"] as const;
const ProposalBase = { id: EntityId, outcome: z.enum(PROPOSAL_OUTCOMES).default("pending"), decidedAt: Millis.optional() };

/** Something the agent drafted that saves or spends: shown as a card, and done only on the learner's click. */
export const ProposalSchema = z.discriminatedUnion("kind", [
  z.strictObject({ ...ProposalBase, kind: z.literal("source"), title: z.string().min(1).max(200), url: HttpsUrl.optional(), query: z.string().max(300).optional(), why: z.string().max(300).optional() }),
  z.strictObject({ ...ProposalBase, kind: z.literal("note"), title: z.string().min(1).max(200), markdown: z.string().min(1).max(20_000), courseId: EntityId.optional() }),
  z.strictObject({
    ...ProposalBase,
    kind: z.literal("course"),
    title: Title,
    goal: z.string().max(500),
    level: z.string().max(40),
    units: z.array(z.strictObject({ title: Title, topics: z.array(Title).max(COURSE_LIMITS.topicsPerUnit) })).min(1).max(COURSE_LIMITS.units),
    draftId: EntityId,
  }),
  z.strictObject({ ...ProposalBase, kind: z.literal("build"), courseId: EntityId, courseTitle: Title, unitIds: z.array(EntityId).min(1).max(COURSE_LIMITS.units), unitTitles: z.array(Title).max(COURSE_LIMITS.units) }),
]);
export type Proposal = z.infer<typeof ProposalSchema>;

export const MessageSchema = z.strictObject({
  id: EntityId,
  role: z.enum(["user", "tutor"]),
  text: z.string().max(COURSE_LIMITS.messageText),
  /** Valid blocks only; a message keeps what validated and drops the rest. */
  blocks: z.array(VisualBlockSchema).max(MAX_BLOCKS_PER_MESSAGE).default([]),
  citations: z.array(CitationSchema).max(30).default([]),
  partlyUnverified: z.boolean().optional(),
  /** For a web-grounded answer: Google's own "Search suggestions" markup, kept as given (shown in a sandboxed frame). */
  searchEntry: z.string().max(8000).optional(),
  trace: TraceLiteSchema.optional(),
  /** The study agent's steps for this answer, in order. */
  steps: z.array(AgentStepLiteSchema).max(40).optional(),
  /** The study agent's citations (`P#`, `W#`). */
  refs: z.array(AgentRefSchema).max(40).optional(),
  /** Cards the agent proposed with this answer, with what the learner chose. */
  proposals: z.array(ProposalSchema).max(10).optional(),
  /** The answer came from general knowledge: nothing the model was given (material, outline, web) covered it. Shown as a tag. */
  offMaterial: z.boolean().optional(),
  createdAt: Millis,
});
export type Message = z.infer<typeof MessageSchema>;

export const ThreadScopeSchema = z.strictObject({
  /** The whole course is in scope. */
  course: z.boolean().default(true),
  /** Pinned sources, when the learner narrowed it. */
  sourceIds: z.array(EntityId).max(50).default([]),
  /** The Web switch. */
  web: z.boolean().default(false),
});

export const ThreadSchema = z.strictObject({
  id: EntityId,
  courseId: EntityId.nullable().default(null),
  mode: TutorModeSchema.default("guide"),
  scope: ThreadScopeSchema.default({ course: true, sourceIds: [], web: false }),
  /** The rolling summary written by `tutor.summarize`. */
  summary: z.string().max(4000).default(""),
  messageCount: z.number().int().nonnegative().max(COURSE_LIMITS.threadMessages).default(0),
  title: z.string().max(120).optional(),
  /** The screen it was asked on. Absent means the Tutor (threads made before agents). */
  surface: ThreadSurfaceSchema.optional(),
  updatedAt: Millis,
});
export type Thread = z.infer<typeof ThreadSchema>;

// ------------------------------------------------------------------------------------------------ job (local only)

export const JOB_STATES = ["queued", "running", "paused", "done", "failed", "cancelled"] as const;
export const JobStateSchema = z.enum(JOB_STATES);
export type JobState = z.infer<typeof JobStateSchema>;

/** The kinds of background work the app queues. P1 and later packages may add more; unknown kinds are rejected on purpose. */
export const JOB_KINDS = [
  "course.outline",
  "course.roadmap",
  "unit.build",
  "source.ingest",
  "source.read",
  "source.digest",
  "web.search",
  "web.fetch",
  "index.build",
  "audio.overview",
  "suggest",
  "tutor.summarize",
] as const;
export const JobKindSchema = z.enum(JOB_KINDS);
export type JobKind = z.infer<typeof JobKindSchema>;

export const JobSchema = z.strictObject({
  id: EntityId,
  kind: JobKindSchema,
  /** Plain JSON the job needs; never a secret, never a large body (those are stored by reference). */
  params: z.record(z.string(), z.unknown()).default({}),
  state: JobStateSchema.default("queued"),
  progress: z.strictObject({ done: z.number().int().nonnegative(), total: z.number().int().nonnegative(), label: z.string().max(120).default("") }).default({ done: 0, total: 0, label: "" }),
  where: z.enum(["device", "cloud", "auto"]).default("auto"),
  attempts: z.number().int().nonnegative().default(0),
  error: z.string().max(500).optional(),
  result: z.unknown().optional(),
  parentId: EntityId.optional(),
  /** The last completed step, so a restarted job resumes (every job is split into idempotent steps). */
  step: z.string().max(80).optional(),
  createdAt: Millis,
  updatedAt: Millis,
});
export type Job = z.infer<typeof JobSchema>;

/** Which job state changes are allowed. A done, failed or cancelled job only moves on by retry (failed, cancelled to queued). */
export const JOB_TRANSITIONS: Record<JobState, readonly JobState[]> = {
  queued: ["running", "paused", "cancelled"],
  running: ["done", "failed", "paused", "cancelled", "queued"],
  paused: ["queued", "cancelled"],
  done: [],
  failed: ["queued"],
  cancelled: ["queued"],
};
export const canTransition = (from: JobState, to: JobState): boolean => JOB_TRANSITIONS[from].includes(to);
