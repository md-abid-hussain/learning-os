import type { Pack } from "@learning-os/schema";
import type { ModelClass } from "@learning-os/kernel";
import type { SubjectProfile } from "./profiles";
import type { OutlineOutput, SectionOutput } from "./schemas";
import type { ConceptOrigin } from "./concepts";
import type { ImageCredit, VisualKind } from "./visuals";

/** The steps of system design 3.5 that this package runs. Audio and references slot in before "assemble". */
export type StepId = "ingest" | "outline" | "sections" | "diagrams" | "verify" | "assemble";

export const STEP_ORDER: StepId[] = ["ingest", "outline", "sections", "diagrams", "verify", "assemble"];

export type StepStatus = "pending" | "running" | "done" | "skipped" | "paused" | "failed";

export type ModelTier = "standard" | "deep";

/** What the teacher gave us. Bytes are not stored in the checkpoint: the caller passes sources again on resume. */
export type SourceInput =
  | { kind: "text"; id: string; title?: string; text: string }
  | { kind: "pages"; id: string; title?: string; pages: { page: number; mimeType: "image/png" | "image/jpeg"; base64: string }[] }
  | { kind: "pdf"; id: string; title?: string; parts: { pageFrom: number; pageTo: number; base64: string }[] };

export interface BuildLimits {
  /** Largest request body, in bytes. System design 3.5: 20 MB. */
  maxRequestBytes: number;
  /** Text longer than this is split into units. */
  maxTextCharsPerUnit: number;
  /** The most source bytes sent with one section. */
  sectionContextBytes: number;
}

export const DEFAULT_LIMITS: BuildLimits = {
  maxRequestBytes: 20 * 1024 * 1024,
  maxTextCharsPerUnit: 60_000,
  sectionContextBytes: 6 * 1024 * 1024,
};

/** The ids of an earlier build of the same material, so a rebuild keeps them (stable ids). */
export interface PreviousBuild {
  packId: string;
  concepts: { id: string; title: string }[];
  questions: { id: string; conceptIds: string[]; stem: string }[];
}

/** Everything a build needs besides the sources. Plain data: it is saved in the checkpoint. */
export interface BuildOptions {
  title: string;
  profile: SubjectProfile;
  /** The learner's own words for what they study; the prompts use it in place of the profile name. */
  subject?: string;
  level: string;
  language: string;
  tier: ModelTier;
  steps: { diagrams: boolean; verify: boolean };
  /** Sections (and diagrams, and checks) in flight at once. */
  concurrency: number;
  maxConcepts: number;
  /** Relative tolerance when comparing a numeric answer key with the computed value. */
  numericTolerance: number;
  packId?: string;
  previous?: PreviousBuild;
  limits: BuildLimits;
  /** Free pictures (Wikimedia Commons, Openverse) for `image` concepts. Absent means on; false draws instead, within the cap. */
  pictures?: boolean;
  /** Where the sources came from. Only `outline`, `brief` or `web` content is ever published to a concept provider. Absent (older checkpoints) means `learner`. */
  origin?: ConceptOrigin;
  /** The unit's picked syllabus topics, with the shared-catalog key a topic was matched to; handed to the concept provider. */
  topics?: { title: string; catalogKey?: string }[];
}

export type BuildOptionsInput = Partial<Omit<BuildOptions, "profile" | "steps" | "limits" | "title">> & {
  title: string;
  profile: SubjectProfile;
  steps?: Partial<BuildOptions["steps"]>;
  limits?: Partial<BuildLimits>;
};

export interface SourceDescriptor {
  id: string;
  kind: SourceInput["kind"];
  title?: string;
  /** SHA-256 of the content, so a resume can tell the sources changed. */
  fingerprint: string;
  bytes: number;
}

/** A piece of a source that fits in one request: a run of text, one page image, or one PDF part. */
export interface Unit {
  id: string;
  sourceId: string;
  label: string;
  bytes: number;
  pageFrom?: number;
  pageTo?: number;
}

export type FlagSeverity = "error" | "warning" | "info";

export type FlagCode =
  | "section-failed"
  | "answer-key-mismatch"
  | "answer-key-unverified"
  | "diagram-rejected"
  | "diagram-failed"
  | "question-dropped"
  | "answer-key-normalised"
  | "worked-example-dropped"
  | "concept-left-out"
  | "prerequisite-dropped"
  | "prerequisite-cycle"
  | "outline-truncated"
  | "validation-failed"
  /** A section was built on the fast model because the main one stayed busy after its retries. */
  | "built-on-fast-model";

/** Something the teacher should look at. The pack is never silently changed to hide it. */
export interface Flag {
  code: FlagCode;
  severity: FlagSeverity;
  step: StepId;
  /** The concept, question or diagram it is about. */
  targetId?: string;
  message: string;
  detail?: Record<string, unknown>;
}

export interface OutlineConcept {
  id: string;
  title: string;
  summary: string;
  prerequisiteIds: string[];
  sourceRefs: { sourceId: string; page?: number }[];
  /** The units sent with this concept's section. */
  unitIds: string[];
  /** The visual plan: what picture, if any, helps here (absent on outlines made before it: none). */
  visual?: VisualKind;
  visualReason?: string;
  imageQuery?: string;
}

export interface SectionRecord {
  conceptId: string;
  status: "pending" | "done" | "failed";
  attempts: number;
  error?: string;
  data?: SectionOutput;
  /** Set when the section was built on the fast model after the main one stayed busy. */
  builtOn?: "fast";
  /** "provider": the concept came from the concept provider (the shared catalog), not from a model call here. */
  from?: "provider";
  /** The concept was handed to the provider's `publish`. */
  published?: boolean;
}

export interface DiagramRecord {
  conceptId: string;
  status: "done" | "none" | "rejected" | "failed";
  format?: "svg" | "mermaid" | "image";
  content?: string;
  alt?: string;
  reason?: string;
  /** For a picture: its author and licence. */
  credit?: ImageCredit;
  /** A model call was made to draw it (these count against the cap). */
  generated?: boolean;
  /** An `image` concept for which no free picture was found. */
  noPicture?: boolean;
}

export interface VerifyRecord {
  /** `${conceptId}:${index}`, the question's position within its section. */
  key: string;
  conceptId: string;
  status: "confirmed" | "mismatch" | "unverified";
  expected?: string;
  computed?: string;
  reason?: string;
  codeRuns: number;
}

export interface StepRecord {
  status: StepStatus;
  startedAt?: number;
  endedAt?: number;
  error?: string;
  /** Short note for the progress screen, for example "9 concepts". */
  detail?: string;
}

export interface Usage {
  calls: number;
  inTokens: number;
  outTokens: number;
  /** Calls whose token counts are the Kernel's estimate because the SDK reported none. */
  estimatedCalls?: number;
}

export type PauseReason = "offline" | "rate-limited" | "cloud-limit" | "aborted";

export type BuildStatus = "running" | "paused" | "failed" | "complete" | "complete-with-flags";

/** The whole job, as plain JSON. Saved after every step and every finished section. */
export interface BuildState {
  version: 1;
  buildId: string;
  createdAt: number;
  updatedAt: number;
  /** Active time across runs; it does not count the time a build sat paused. */
  elapsedMs: number;
  status: BuildStatus;
  pauseReason?: PauseReason;
  options: BuildOptions;
  sources: SourceDescriptor[];
  units: Unit[];
  /** Unit ids grouped into requests that each fit the size limit. */
  batches: string[][];
  steps: Record<StepId, StepRecord>;
  /** The model's raw outline for each request, kept so a resume does not ask again. */
  outlineBatches: Record<string, OutlineOutput["concepts"]>;
  outline: OutlineConcept[];
  sections: Record<string, SectionRecord>;
  diagrams: Record<string, DiagramRecord>;
  verification: Record<string, VerifyRecord>;
  flags: Flag[];
  usageByModel: Partial<Record<ModelClass, Usage>>;
  usageByStep: Partial<Record<StepId, Usage>>;
  pack?: Pack;
  checksum?: string;
}

export interface StepReport {
  id: StepId;
  status: StepStatus;
  durationMs?: number;
  detail?: string;
  error?: string;
}

export interface SectionReport {
  conceptId: string;
  title: string;
  status: SectionRecord["status"];
  attempts: number;
  questions: number;
  error?: string;
  /** "fast" when the section was built on the fast model after the main one stayed busy. */
  builtOn?: "fast";
}

/** What the build progress and review screens read. Derived from the state; nothing else is stored. */
export interface BuildReport {
  buildId: string;
  title: string;
  status: BuildStatus;
  pauseReason?: PauseReason;
  tier: ModelTier;
  /** The model classes used, with the model names when the caller supplied them. */
  models: { modelClass: ModelClass; name?: string; calls: number; inTokens: number; outTokens: number }[];
  steps: StepReport[];
  sections: SectionReport[];
  flags: Flag[];
  tokens: { inTokens: number; outTokens: number; calls: number; estimatedCalls: number };
  elapsedMs: number;
  counts: { concepts: number; questions: number; workedExamples: number; diagrams: number };
  checksum?: string;
}

export interface BuiltPack {
  pack: Pack;
  checksum: string;
}

export interface BuildOutcome {
  status: BuildStatus;
  state: BuildState;
  report: BuildReport;
  built?: BuiltPack;
}

export type BuildEvent =
  | { type: "step"; step: StepId; status: StepStatus; detail?: string }
  | { type: "section"; conceptId: string; title: string; status: SectionRecord["status"]; done: number; total: number }
  | { type: "flag"; flag: Flag }
  | { type: "checkpoint"; state: BuildState }
  /** After each finished section: a valid pack of the concepts written so far, marked partial, with the ones still to write. */
  | { type: "partial"; pack: Pack; ready: number; total: number }
  | { type: "paused"; reason: PauseReason };
