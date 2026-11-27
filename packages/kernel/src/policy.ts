import { ON_DEVICE_INPUT_BUDGET } from "./limits";
import type { Decision, Env, ModelClass, SamplingMode, TaskKind, TaskSpec } from "./types";

/**
 * The handoff policy: where each kind of task starts, and when (and whether) it moves between the device and the cloud.
 * This table is the one source of truth. The router, the Kernel, the trace wording and the Device page's "What runs
 * where" all read it, and a screen passes only the kind and the content, never these settings (a task may still override
 * one for a good reason, but none does today).
 *
 * The rule of thumb it encodes: the device does every short, single-turn task, online or offline. The cloud does what the
 * device cannot (a PDF or a long document, tools, search, long output), and nothing else by default.
 */

/** Why a task moved from the device to the cloud after it started or finished on the device. */
export type EscalationReason =
  /** The structured answer was still invalid after the one repair attempt. */
  | "invalid-output"
  /** A grade whose confidence was below the threshold. */
  | "low-confidence"
  /** The device run passed its time limit with no first word. */
  | "no-first-word"
  /** The device could not start a model session, twice. A kind that may move on a slow device may move on one that will not start. */
  | "device-start-failed";

export interface TaskProfile {
  kind: TaskKind;
  /** What a person reads in "What runs where". */
  label: string;
  summary: string;
  /** `device`: tries the device first, online or offline. `cloud`: cloud only, because the device cannot do it. */
  start: "device" | "cloud";
  urgency: "interactive" | "background";
  /** The input can be split and processed piece by piece on the device, so size alone never sends it to the cloud. */
  chunkable: boolean;
  /** Most input tokens the device takes for this kind of task (never above the platform's budget). */
  deviceInputTokens: number;
  /** Most output tokens asked of the device for this kind of task. */
  deviceOutputTokens: number;
  /**
   * "most-predictable" for every on-device task: grading and hints must give the same answer for the same input. This is for
   * consistency, not speed (it made no measurable speed difference on the owner's GPU).
   */
  sampling: SamplingMode;
  /** Never leaves the device (the notes stay here), whatever its size. Shown as "Never" in "What runs where". */
  staysOnDevice: boolean;
  /** The reasons this kind of task may move to the cloud, besides being too large or needing a cloud capability. */
  escalatesOn: readonly EscalationReason[];
}

const WEB_BUDGET = ON_DEVICE_INPUT_BUDGET.web;
const device = (
  kind: TaskKind,
  label: string,
  summary: string,
  over: Partial<Omit<TaskProfile, "kind" | "label" | "summary">> = {},
): TaskProfile => ({
  kind,
  label,
  summary,
  start: "device",
  urgency: "interactive",
  chunkable: false,
  deviceInputTokens: WEB_BUDGET,
  deviceOutputTokens: 700,
  sampling: "most-predictable",
  staysOnDevice: false,
  escalatesOn: ["invalid-output", "no-first-word"],
  ...over,
});
const cloud = (kind: TaskKind, label: string, summary: string, over: Partial<Omit<TaskProfile, "kind" | "label" | "summary">> = {}): TaskProfile => ({
  kind,
  label,
  summary,
  start: "cloud",
  urgency: "background",
  chunkable: false,
  deviceInputTokens: 0,
  deviceOutputTokens: 0,
  sampling: "most-predictable",
  staysOnDevice: false,
  escalatesOn: [],
  ...over,
});

export const TASK_PROFILES: Record<TaskKind, TaskProfile> = {
  explain: device("explain", "Explanations and simpler versions", "Another way to read a passage of a pack.", { deviceOutputTokens: 400 }),
  hint: device("hint", "Hints", "One hint for a wrong answer; never the final answer.", { deviceOutputTokens: 120 }),
  grade: device("grade", "Marking written answers", "Marks a written answer against the pack's rubric.", {
    deviceOutputTokens: 700,
    escalatesOn: ["invalid-output", "low-confidence", "no-first-word"],
  }),
  "grade.ink": device("grade.ink", "Reading handwriting", "Reads a handwritten answer from the page, line by line, for the learner to confirm before it is marked.", {
    deviceOutputTokens: 700,
    escalatesOn: ["invalid-output", "low-confidence", "no-first-word"],
  }),
  quiz: device("quiz", "Quick quizzes", "Short practice questions from a pack.", { deviceOutputTokens: 700 }),
  plan: device("plan", "Study plan wording", "Puts a plan into plain words.", { deviceOutputTokens: 400, urgency: "background" }),
  classify: device("classify", "Understanding what you typed", "Works out what a short request means.", { deviceOutputTokens: 16, deviceInputTokens: 1500 }),
  rerank: device("rerank", "Ranking search results", "Puts the best few search results in order for a question.", {
    deviceOutputTokens: 40,
    deviceInputTokens: 2000,
    // A re-rank only helps when it is valid: a bad answer is retried once, then moved to the cloud; being slow is not a reason, the search order is already a fine answer.
    escalatesOn: ["invalid-output"],
  }),
  cleanup: device("cleanup", "Tidying notes", "Cleans up the text of a note.", { deviceOutputTokens: 700, chunkable: true }),
  teachback: device("teachback", "Checking your explanation", "Compares a concept you explained in your own words with the pack's key points.", {
    deviceOutputTokens: 600,
    escalatesOn: ["invalid-output", "low-confidence", "no-first-word"],
  }),
  "pack.quick": device("pack.quick", "Quick packs from short notes", "Turns short notes into a pack, step by step, on this device.", {
    deviceOutputTokens: 1500,
    // Quick packs are device-only (the notes never leave), so these steps never move.
    staysOnDevice: true,
    escalatesOn: [],
  }),
  "audio.script": device("audio.script", "Audio lesson scripts", "Writes what an audio lesson will say: short sections on the device, longer ones in the cloud.", {
    deviceOutputTokens: 900,
    urgency: "background",
  }),
  // The rebuild's kinds (architecture.md section 2.2).
  intent: device("intent", "Understanding what you typed", "Works out what the omnibar request means; the rules answer first and this only helps when they cannot.", {
    deviceOutputTokens: 16,
    deviceInputTokens: 1500,
    // No model, no cloud: the rules answer alone.
    escalatesOn: [],
  }),
  "syllabus.parse": device("syllabus.parse", "Reading a syllabus", "Turns a syllabus into a course draft: short text on the device, long text, PDFs and photos in the cloud.", {
    deviceInputTokens: 3000,
    deviceOutputTokens: 1500,
    urgency: "background",
    // A busy or stuck device must not hold a person at a course draft for minutes: no first word in time (90 s for a structured answer) moves it to the cloud.
    escalatesOn: ["invalid-output", "no-first-word"],
  }),
  "course.roadmap": cloud("course.roadmap", "Course roadmaps", "Lays out a course's units and what depends on what; the device may do up to 12 units.", {
    urgency: "background",
  }),
  "web.search": cloud("web.search", "Searching the web", "Google Search grounding: sources come back with the answer.", { urgency: "interactive" }),
  "web.fetch": cloud("web.fetch", "Reading a web page", "Reads one or more web addresses with URL context.", { urgency: "interactive" }),
  "source.read": device("source.read", "Reading a source", "Reads the text of a photo or a scanned page when a source is added to the library: on the device when its model is ready, otherwise in the cloud.", {
    deviceOutputTokens: 700,
    escalatesOn: ["invalid-output", "low-confidence", "no-first-word"],
  }),
  "source.digest": device("source.digest", "Source digests", "A three-line digest, key terms and suggested units for a source.", {
    chunkable: true,
    urgency: "background",
    deviceOutputTokens: 500,
    // The digest is optional and written on the device on purpose (the library handler skips it when the device is busy): it never moves for a missing first word.
    escalatesOn: ["invalid-output"],
  }),
  "tutor.turn": device("tutor.turn", "Tutor answers", "One turn of the tutor chat, from your passages, on the device or in the cloud.", {
    deviceOutputTokens: 700,
    escalatesOn: ["invalid-output", "no-first-word"],
  }),
  "tutor.summarize": device("tutor.summarize", "Summarising a long chat", "Keeps a short running summary of a long thread, in the background.", {
    urgency: "background",
    deviceOutputTokens: 300,
    escalatesOn: [],
  }),
  "tutor.live": cloud("tutor.live", "Voice tutor", "A spoken conversation with the Live API.", { urgency: "interactive" }),
  "visual.block": device("visual.block", "Diagrams, charts and tables", "One visual block: small ones on the device, large ones and checked maths in the cloud.", {
    deviceOutputTokens: 900,
    escalatesOn: ["invalid-output", "no-first-word"],
  }),
  "cards.make": device("cards.make", "Flashcards", "Flashcards from a passage, an answer or any text.", { deviceOutputTokens: 700, urgency: "background" }),
  "audio.overview": cloud("audio.overview", "Audio overviews", "A script for two voices; the speaking is the `speak` task.", { urgency: "background" }),
  suggest: device("suggest", "Suggestions on Home", "What to do next; skipped when the device is not ready.", {
    urgency: "background",
    deviceOutputTokens: 300,
    escalatesOn: [],
  }),
  "code.explain": device("code.explain", "Explaining code", "A line-by-line explanation of a code block.", { deviceOutputTokens: 700 }),
  probe: device("probe", "Kernel lab", "A developer's test prompt.", { deviceOutputTokens: 700 }),
  warmup: device("warmup", "Loading the model", "A tiny run that keeps the model ready.", { deviceOutputTokens: 8, urgency: "background", staysOnDevice: true, escalatesOn: [] }),

  transcribe: cloud("transcribe", "Turning speech into text", "Dictation: transcribes a recording, which only the cloud can take as audio.", { urgency: "interactive" }),
  "live.transcribe": cloud("live.transcribe", "Live dictation", "Words in the box while you speak: a few seconds of a recording at a time, transcribed as they come.", { urgency: "interactive" }),
  speak: cloud("speak", "Audio lessons", "Speaks a lesson's script aloud with the text-to-speech model.", { urgency: "background" }),
  solve: cloud("solve", "Worked solutions", "Long step-by-step solutions to photographed problems.", { urgency: "interactive" }),
  chat: cloud("chat", "Conversations", "Multi-turn chat, which the device cannot hold.", { urgency: "interactive" }),
  research: cloud("research", "Web research", "Searches the web.", { urgency: "interactive" }),
  agent: cloud("agent", "Agents with tools", "Tasks that call tools.", { urgency: "interactive" }),
  "pack.outline": cloud("pack.outline", "Pack builds from PDFs and long documents", "Reads the whole material and outlines the pack."),
  "pack.section": cloud("pack.section", "Pack builds from PDFs and long documents", "Writes one concept's explanations, questions and examples."),
  "pack.diagram": cloud("pack.diagram", "Diagrams", "Draws a diagram for a concept."),
  "pack.verify": cloud("pack.verify", "Checking numeric answers", "Runs the maths to confirm an answer key."),
};

/** The kinds the rebuild adds. The previous app did not use them. */
export const REBUILD_TASK_KINDS = ["intent", "syllabus.parse", "course.roadmap", "web.search", "web.fetch", "source.digest", "source.read", "tutor.turn", "tutor.summarize", "tutor.live", "visual.block", "cards.make", "audio.overview", "suggest", "code.explain"] as const satisfies readonly TaskKind[];

export const profileOf = (kind: TaskKind): TaskProfile => TASK_PROFILES[kind];

/** A grade below this confidence is one the device was unsure of. */
export const LOW_CONFIDENCE_THRESHOLD = 0.6;

/**
 * How long a device run may go without a first word before it moves to the cloud. A cold start (the model loading into
 * memory) took 17 s on the owner's PC, so this is well above that.
 */
export const DEVICE_FIRST_WORD_LIMIT_MS = 30_000;

/** Why a task did not move to the cloud when its policy said it could. */
export type StayReason = "offline" | "device-only" | "cloud-limit" | "not-for-this-kind" | "not-on-device";

export type EscalationDecision = { escalate: true; decision: Extract<Decision, { action: "run" }> } | { escalate: false; why: StayReason };

/**
 * Whether a task that has run on the device may move to the cloud for `reason`, and where it would run. Never offline,
 * never under a device-only task or workspace policy, never when the cloud allowance is used up, and only for the reasons
 * the kind's profile lists.
 */
export function escalationDecision(task: Pick<TaskSpec, "kind" | "privacy">, env: Env, reason: EscalationReason): EscalationDecision {
  if (task.privacy === "device-only" || env.policyDeviceOnly) return { escalate: false, why: "device-only" };
  if (!env.online) return { escalate: false, why: "offline" };
  if (env.cloudBudgetExhausted) return { escalate: false, why: "cloud-limit" };
  // A device that will not start is a device that gave no first word: the kinds that may move for the one may move for the other.
  const listed: EscalationReason = reason === "device-start-failed" ? "no-first-word" : reason;
  if (!profileOf(task.kind).escalatesOn.includes(listed)) return { escalate: false, why: "not-for-this-kind" };
  const modelClass: ModelClass = "cloudSmart";
  return {
    escalate: true,
    decision: { action: "run", target: "cloud", mode: "ONLY_IN_CLOUD", modelClass, reason: ESCALATED[reason], chunked: false },
  };
}

export const ESCALATED = {
  "invalid-output": "escalated-invalid-output",
  "low-confidence": "escalated-low-confidence",
  "no-first-word": "escalated-no-first-word",
  "device-start-failed": "escalated-device-start",
} as const satisfies Record<EscalationReason, string>;
