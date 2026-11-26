import { z } from "zod";
import { Bm25Index, KernelError, rerankCandidates, type Kernel, type Task, type Trace } from "@learning-os/kernel";
import type { Question } from "@learning-os/schema";
import corpusFile from "../../../../../../prompts/lab/corpus.json";
import { friendlyError } from "@/jobs/labels";
import { explainTask } from "@/kernel/tutor/tutorTasks";
import { EXPLAIN_VARIANTS } from "@/kernel/tutor/tutorPrompts";
import { storage } from "@/kernel/storage";
import { gradeAnswer, hintTask, tidyHint } from "@/features/study/lib/grading";
import { readInk, type InkImage } from "@/features/study/lib/inkRead";
import { leaksAnswer } from "@/features/study/lib/hintLeak";

/**
 * The Hybrid Lab: a fixed, bundled corpus run through the on-device model and the cloud, side by side, so the comparison is
 * measured rather than claimed. It makes every call through the Kernel. The on-device arm is kept on the device
 * (`privacy: "device-only"`), so a cloud answer can never be recorded as an on-device one; the cloud arm is sent to the cloud
 * on purpose. An arm that cannot run (no local model, offline) is recorded as skipped, with the reason, never filled in.
 */

// --- The corpus ---------------------------------------------------------------------------------

const Corpus = z.object({
  version: z.literal(1),
  grading: z.array(
    z.object({
      id: z.string(),
      stem: z.string(),
      reference: z.string(),
      criteria: z.array(z.object({ description: z.string(), marks: z.number().positive() })).min(1),
      answer: z.string(),
      /** What a person marked this answer. */
      referenceMarks: z.number().min(0),
    }),
  ),
  /** Handwriting samples: the lines the page says. The lab draws them (typeset in a cursive face) and the owner can add their own. */
  handwriting: z.array(z.object({ id: z.string(), lines: z.array(z.string().min(1)).min(1) })).default([]),
  /** Pack search: passages and labelled queries (which passage answers each). Lexically hard on purpose: a query shares few words with its passage. */
  search: z
    .object({
      passages: z.array(z.object({ id: z.string(), label: z.string(), text: z.string() })).min(2),
      queries: z.array(z.object({ id: z.string(), query: z.string(), expected: z.string() })),
    })
    .default({ passages: [{ id: "a", label: "a", text: "a" }, { id: "b", label: "b", text: "b" }], queries: [] }),
  explain: z.array(z.object({ id: z.string(), conceptTitle: z.string(), variant: z.enum(EXPLAIN_VARIANTS), passage: z.string(), context: z.string() })),
  hints: z.array(
    z.object({
      id: z.string(),
      type: z.enum(["numeric", "mcq", "short"]),
      stem: z.string(),
      answer: z.string(),
      /** A wrong attempt the hint is for. */
      attempt: z.string(),
      options: z.array(z.string()).optional(),
    }),
  ),
});
export type LabCorpus = z.infer<typeof Corpus>;
export const corpus: LabCorpus = Corpus.parse(corpusFile);

// --- Results ------------------------------------------------------------------------------------

export type Arm = "device" | "cloud";
export type SkipReason = "no-local-model" | "offline" | "stopped";

/** One arm of one item: it ran (with timings), was skipped (with why), or failed (with a plain message). */
export type ArmResult<T> =
  | ({ status: "ok"; /** New-session first word, from the Kernel's trace. */ firstWordMs: number | null; /** Whole answer. */ totalMs: number } & T)
  | { status: "skipped"; why: SkipReason }
  | { status: "failed"; message: string };

export interface GradeRow {
  id: string;
  available: number;
  referenceMarks: number;
  device: ArmResult<{ marks: number; confidence: number }>;
  cloud: ArmResult<{ marks: number; confidence: number }>;
}
export interface ExplainRow {
  id: string;
  variant: string;
  device: ArmResult<{ words: number }>;
  cloud: ArmResult<{ words: number }>;
}
export interface HintRow {
  id: string;
  device: ArmResult<{ revealsAnswer: boolean }>;
  cloud: ArmResult<{ revealsAnswer: boolean }>;
}

/** One handwriting sample: what the page says, and how each arm read it. */
export interface HandwritingRow {
  id: string;
  expected: string;
  /** How the page was made: typeset in a cursive face (a proxy) or drawn by the owner. */
  source: "typeset" | "drawn";
  device: ArmResult<HandwritingRead>;
  cloud: ArmResult<HandwritingRead>;
}
export interface HandwritingRead {
  text: string;
  /** Edits needed to turn the read into the expected text, over the expected length (0 is exact, 1 is nothing right). */
  errorRate: number;
  /** The model said it could not read it, or was unsure of a line. */
  unsure: boolean;
  readable: boolean;
}

/** One labelled search query: where the right passage landed with each way of ranking, 1 being first, null when it was not in the short list. */
export interface SearchRow {
  id: string;
  query: string;
  /** BM25 alone: code, no model, so it always runs. */
  bm25: { rank: number | null };
  /** BM25, then the on-device model re-ranks the short list. */
  device: ArmResult<{ rank: number | null }>;
  /** BM25, then the cloud model re-ranks the same short list. */
  cloud: ArmResult<{ rank: number | null }>;
}

export interface LabResult {
  version: 1;
  startedAt: number;
  finishedAt: number;
  /** What the device and connection were when it started. */
  startedWith: { online: boolean; deviceReady: boolean };
  grading: GradeRow[];
  explain: ExplainRow[];
  hints: HintRow[];
  /** Absent in results saved before handwriting was added. */
  handwriting?: HandwritingRow[];
  /** Absent in results saved before pack search was added. */
  search?: SearchRow[];
}

export interface LabProgress {
  done: number;
  total: number;
  label: string;
}

export interface LabEnv {
  online: boolean;
  deviceReady: boolean;
}

const KEY = "learningOs.hybridLab.v1";

export const labStore = {
  load(): LabResult | null {
    const raw = storage.get(KEY);
    if (!raw) return null;
    try {
      const value = JSON.parse(raw) as LabResult;
      return value?.version === 1 && Array.isArray(value.grading) ? value : null;
    } catch {
      return null;
    }
  },
  save: (result: LabResult) => storage.set(KEY, JSON.stringify(result)),
  clear: () => storage.remove(KEY),
};

// --- Running ------------------------------------------------------------------------------------

export const questionOf = (item: LabCorpus["grading"][number]): Question => ({
  id: item.id,
  conceptIds: ["lab"],
  type: "short",
  stem: item.stem,
  answer: item.reference,
  hintLadder: [],
  rubric: { criteria: item.criteria.map((c, i) => ({ id: `c${i + 1}`, description: c.description, marks: c.marks })) },
});

const hintQuestionOf = (item: LabCorpus["hints"][number]): Question =>
  ({
    id: item.id,
    conceptIds: ["lab"],
    type: item.type,
    stem: item.stem,
    answer: item.answer,
    hintLadder: [],
    ...(item.options ? { options: item.options } : {}),
    ...(item.type === "short" ? { rubric: { criteria: [{ id: "c1", description: "Gives the reason", marks: 1 }] } } : {}),
  }) as Question;

const wordCount = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;

const messageOf = (error: unknown): string =>
  error instanceof KernelError ? `The Kernel refused it (${error.code}).` : error instanceof Error && error.message ? friendlyError(error.message) : "It did not finish.";

/** Run one arm. The on-device arm only counts when the trace says it ran on the device; anything else is a failure, not a result. */
async function arm<T extends object>(
  which: Arm,
  env: LabEnv,
  signal: AbortSignal | undefined,
  run: () => Promise<{ trace: Trace; value: T }>,
): Promise<ArmResult<T>> {
  if (signal?.aborted) return { status: "skipped", why: "stopped" };
  if (which === "device" && !env.deviceReady) return { status: "skipped", why: "no-local-model" };
  if (which === "cloud" && !env.online) return { status: "skipped", why: "offline" };
  try {
    const { trace, value } = await run();
    if (which === "device" && trace.target !== "device") return { status: "failed", message: "It ran in the cloud, so it is not counted as an on-device result." };
    if (which === "cloud" && trace.target !== "cloud") return { status: "failed", message: "It ran on the device, so it is not counted as a cloud result." };
    return { status: "ok", firstWordMs: trace.firstChunkMs, totalMs: trace.latencyMs, ...value };
  } catch (error) {
    if (signal?.aborted) return { status: "skipped", why: "stopped" };
    return { status: "failed", message: messageOf(error) };
  }
}

/** Mark a text task as one the person sent to the cloud, or keep it on the device. */
const placed = (task: Task, which: Arm): Task => (which === "device" ? { ...task, privacy: "device-only" } : { ...task, needs: [...(task.needs ?? []), "learner-chose-cloud"] });

// --- Handwriting scoring (pure) -----------------------------------------------------------------

const flat = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim();

/** The fewest single-character edits that turn `a` into `b`. */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length]!;
}

/** How far a read is from what the page says: 0 when the same (ignoring case and spacing), 1 at worst. */
export function errorRate(expected: string, read: string): number {
  const want = flat(expected);
  return Math.min(1, editDistance(want, flat(read)) / Math.max(1, want.length));
}

/** A handwriting sample to run: the picture, and the text it says. */
export interface HandwritingSample {
  id: string;
  lines: string[];
  source: "typeset" | "drawn";
  image: InkImage;
}

export interface RunOptions {
  env: LabEnv;
  now?: () => number;
  signal?: AbortSignal;
  onProgress?: (progress: LabProgress) => void;
  /** Makes the picture for a bundled handwriting sample (the browser draws it). Without it the bundled samples are not run. */
  renderHandwriting?: (lines: string[]) => Promise<InkImage>;
  /** Pages the owner drew themselves, run after the bundled samples. */
  drawnSamples?: HandwritingSample[];
  /** Wraps the whole run, so the app can keep lab runs out of the share meter. */
  wrap?: <T>(work: () => Promise<T>) => Promise<T>;
}

/** Run the whole corpus on both arms, one item at a time, and return the result. Never throws for an arm's failure. */
export async function runLab(kernel: Kernel, options: RunOptions): Promise<LabResult> {
  const { env, signal } = options;
  const now = options.now ?? Date.now;
  const wrap = options.wrap ?? (<T,>(work: () => Promise<T>) => work());
  const handwritingItems = options.renderHandwriting ? corpus.handwriting.length : 0;
  const total = (corpus.grading.length + corpus.explain.length + corpus.hints.length + handwritingItems + (options.drawnSamples?.length ?? 0) + corpus.search.queries.length) * 2;
  let done = 0;
  const step = (label: string) => options.onProgress?.({ done, total, label });
  const finish = () => {
    done += 1;
  };

  return wrap(async () => {
    const startedAt = now();
    const grading: GradeRow[] = [];
    const explain: ExplainRow[] = [];
    const hints: HintRow[] = [];

    for (const item of corpus.grading) {
      const question = questionOf(item);
      const available = item.criteria.reduce((sum, c) => sum + c.marks, 0);
      const row: GradeRow = { id: item.id, available, referenceMarks: item.referenceMarks, device: { status: "skipped", why: "stopped" }, cloud: { status: "skipped", why: "stopped" } };
      for (const which of ["device", "cloud"] as const) {
        step(`Marking "${item.id}" ${which === "device" ? "on this device" : "in the cloud"}`);
        row[which] = await arm(which, env, signal, async () => {
          const result = await gradeAnswer(kernel, question, item.answer, { language: "en", signal, ...(which === "device" ? { privacy: "device-only" as const } : { cloud: true }) });
          if (result.status !== "done") throw new Error(result.status === "stayed" ? "The cloud check was not allowed here." : "It was queued instead of run.");
          return { trace: result.trace, value: { marks: result.grade.earned, confidence: result.grade.confidence } };
        });
        finish();
      }
      grading.push(row);
    }

    for (const item of corpus.explain) {
      const base = explainTask({ conceptTitle: item.conceptTitle, variant: item.variant, passage: item.passage, context: item.context, language: "en" });
      const row: ExplainRow = { id: item.id, variant: item.variant, device: { status: "skipped", why: "stopped" }, cloud: { status: "skipped", why: "stopped" } };
      for (const which of ["device", "cloud"] as const) {
        step(`Explaining "${item.conceptTitle}" ${which === "device" ? "on this device" : "in the cloud"}`);
        row[which] = await arm(which, env, signal, async () => {
          const result = await kernel.run({ ...placed(base, which), signal });
          if (result.status !== "done") throw new Error("It was queued instead of run.");
          return { trace: result.trace, value: { words: wordCount(result.text) } };
        });
        finish();
      }
      explain.push(row);
    }

    for (const item of corpus.hints) {
      const question = hintQuestionOf(item);
      const base = hintTask({ question, attempt: item.attempt, earlierHints: [], language: "en", signal });
      const row: HintRow = { id: item.id, device: { status: "skipped", why: "stopped" }, cloud: { status: "skipped", why: "stopped" } };
      for (const which of ["device", "cloud"] as const) {
        step(`Hint for "${item.id}" ${which === "device" ? "on this device" : "in the cloud"}`);
        row[which] = await arm(which, env, signal, async () => {
          const result = await kernel.run(placed(base, which));
          if (result.status !== "done") throw new Error("It was queued instead of run.");
          // The same check the Practice screen applies before showing a hint, but counted here instead of replaced.
          return { trace: result.trace, value: { revealsAnswer: leaksAnswer(tidyHint(result.text), question) } };
        });
        finish();
      }
      hints.push(row);
    }

    const handwriting: HandwritingRow[] = [];
    const samples: HandwritingSample[] = [];
    for (const item of options.renderHandwriting ? corpus.handwriting : []) {
      try {
        samples.push({ id: item.id, lines: item.lines, source: "typeset", image: await options.renderHandwriting!(item.lines) });
      } catch {
        // The browser could not draw it: the sample is left out of the lab rather than counted as a failed read.
        done += 2;
      }
    }
    samples.push(...(options.drawnSamples ?? []));
    for (const sample of samples) {
      const expected = sample.lines.join("\n");
      const row: HandwritingRow = { id: sample.id, expected, source: sample.source, device: { status: "skipped", why: "stopped" }, cloud: { status: "skipped", why: "stopped" } };
      for (const which of ["device", "cloud"] as const) {
        step(`Reading "${sample.id}" ${which === "device" ? "on this device" : "in the cloud"}`);
        row[which] = await arm(which, env, signal, async () => {
          const result = await readInk(kernel, sample.image, { signal, ...(which === "device" ? { privacy: "device-only" as const } : { cloud: true }) });
          if (result.status !== "done") throw new Error(result.status === "stayed" ? "The cloud read was not allowed here." : "It was queued instead of run.");
          const text = result.lines.map((l) => l.text).join("\n");
          return { trace: result.trace, value: { text, errorRate: result.readable ? errorRate(expected, text) : 1, unsure: result.unsure, readable: result.readable } };
        });
        finish();
      }
      handwriting.push(row);
    }

    const search = await runSearch(kernel, options, step, finish);

    return { version: 1, startedAt, finishedAt: now(), startedWith: { online: env.online, deviceReady: env.deviceReady }, grading, explain, hints, handwriting, search };
  });
}

// --- Pack search --------------------------------------------------------------------------------

/** How many BM25 results a model is asked to put in order, the same as the app does. */
const SEARCH_CANDIDATES = 8;

/** 1-based place of `id` in `ids`, or null when it is not there. */
export const rankOf = (ids: readonly string[], id: string): number | null => {
  const at = ids.indexOf(id);
  return at < 0 ? null : at + 1;
};

/**
 * Each labelled query is searched with BM25 (code, so no model), then the same short list is re-ranked on the device and in the
 * cloud. The three are compared on where the right passage lands.
 */
async function runSearch(kernel: Kernel, options: RunOptions, step: (label: string) => void, finish: () => void): Promise<SearchRow[]> {
  const { env, signal } = options;
  const index = new Bm25Index(corpus.search.passages);
  const rows: SearchRow[] = [];
  for (const item of corpus.search.queries) {
    const found = index.search(item.query, SEARCH_CANDIDATES).map((h) => h.doc);
    // A query that shares few words with its passage finds fewer than a full list. So the models are measured on the same
    // number of candidates, the list is filled with the other passages (in corpus order) after what search found.
    const filler = corpus.search.passages.filter((p) => !found.some((f) => f.id === p.id));
    const candidates = [...found, ...filler].slice(0, SEARCH_CANDIDATES);
    const row: SearchRow = {
      id: item.id,
      query: item.query,
      bm25: { rank: rankOf(found.map((c) => c.id), item.expected) },
      device: { status: "skipped", why: "stopped" },
      cloud: { status: "skipped", why: "stopped" },
    };
    for (const which of ["device", "cloud"] as const) {
      step(`Searching "${item.id}" ${which === "device" ? "on this device" : "in the cloud"}`);
      row[which] = await arm(which, env, signal, async () => {
        const result = await rerankCandidates(kernel, item.query, candidates, { ...(signal ? { signal } : {}), ...(which === "device" ? { privacy: "device-only" as const } : { cloud: true }) });
        if (!result.trace) throw new Error("No usable answer from the model, so the search order stayed.");
        return { trace: result.trace, value: { rank: rankOf(result.ids, item.expected) } };
      });
      finish();
    }
    rows.push(row);
  }
  return rows;
}

// --- Summary (pure) -----------------------------------------------------------------------------

const median = (values: number[]): number | null => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};

export interface Timing {
  runs: number;
  firstWordMs: number | null;
  totalMs: number | null;
}

export interface HandwritingSummary extends Timing {
  /** Samples this arm read. */
  of: number;
  /** Middle error rate over those (0 exact, 1 nothing right); null when none ran. */
  medianErrorRate: number | null;
  /** Samples read with no error at all (ignoring case and spacing). */
  exact: number;
  /** Samples the model said it was unsure of or could not read. */
  unsure: number;
}

export interface SearchSummary extends Timing {
  /** Queries this way of ranking was measured on. */
  of: number;
  /** Queries whose right passage came first. */
  top1: number;
  /** Mean of 1 / place of the right passage (1 is always first, 0 never found). */
  mrr: number | null;
}

export interface LabSummary {
  grading: {
    items: number;
    /** Items both arms marked. */
    compared: number;
    /** Of those, the number whose device and cloud marks differ by at most one mark. */
    agreeing: number;
    agreement: number | null;
    /** Device and cloud within one mark of the person's marks, over the items each arm marked. */
    deviceNearReference: { of: number; within: number };
    cloudNearReference: { of: number; within: number };
    device: Timing;
    cloud: Timing;
  };
  explain: { device: Timing; cloud: Timing };
  hints: { device: { of: number; revealing: number }; cloud: { of: number; revealing: number } };
  handwriting: { items: number; device: HandwritingSummary; cloud: HandwritingSummary };
  /** Pack search: BM25 alone against BM25 plus a device re-rank and BM25 plus a cloud re-rank, on the same labelled queries. */
  search: { items: number; bm25: SearchSummary; device: SearchSummary; cloud: SearchSummary };
  /** Of the on-device runs in this lab, the share that completed on the device (the rest were skipped or failed). */
  deviceShare: { completed: number; attempted: number; share: number | null };
  /** What could not run, and why, so the page can say so instead of leaving a blank. */
  notRun: { arm: Arm; what: "grading" | "explain" | "hints" | "handwriting" | "search"; why: string; count: number }[];
}

const within = (a: number, b: number) => Math.abs(a - b) <= 1;

function timing<T extends { status: string }>(rows: T[]): Timing {
  const ok = rows.filter((r): r is T & { firstWordMs: number | null; totalMs: number } => r.status === "ok");
  return {
    runs: ok.length,
    firstWordMs: median(ok.flatMap((r) => (r.firstWordMs === null ? [] : [r.firstWordMs]))),
    totalMs: median(ok.map((r) => r.totalMs)),
  };
}

function handwritingSummary(rows: HandwritingRow[], which: Arm): HandwritingSummary {
  const ok = rows.flatMap((r) => (r[which].status === "ok" ? [r[which] as Extract<ArmResult<HandwritingRead>, { status: "ok" }>] : []));
  return {
    ...timing(rows.map((r) => r[which])),
    of: ok.length,
    medianErrorRate: median(ok.map((r) => r.errorRate)),
    exact: ok.filter((r) => r.errorRate === 0).length,
    unsure: ok.filter((r) => r.unsure).length,
  };
}

const reciprocal = (rank: number | null) => (rank === null ? 0 : 1 / rank);
function searchPart(ranks: (number | null)[], timings: Timing): SearchSummary {
  return { ...timings, of: ranks.length, top1: ranks.filter((r) => r === 1).length, mrr: ranks.length === 0 ? null : ranks.map(reciprocal).reduce((a, b) => a + b, 0) / ranks.length };
}
export function searchSummary(rows: SearchRow[]): LabSummary["search"] {
  const arms = (which: "device" | "cloud") => rows.flatMap((r) => (r[which].status === "ok" ? [(r[which] as { rank: number | null }).rank] : []));
  return {
    items: rows.length,
    // BM25 is code: no time worth reporting.
    bm25: searchPart(rows.map((r) => r.bm25.rank), { runs: rows.length, firstWordMs: null, totalMs: null }),
    device: searchPart(arms("device"), timing(rows.map((r) => r.device))),
    cloud: searchPart(arms("cloud"), timing(rows.map((r) => r.cloud))),
  };
}

export function summarize(result: LabResult): LabSummary {
  const handwriting = result.handwriting ?? [];
  const both = result.grading.flatMap((row) => (row.device.status === "ok" && row.cloud.status === "ok" ? [{ d: row.device.marks, c: row.cloud.marks }] : []));
  const agreeing = both.filter((b) => within(b.d, b.c)).length;
  const deviceOk = result.grading.flatMap((row) => (row.device.status === "ok" ? [{ marks: row.device.marks, ref: row.referenceMarks }] : []));
  const cloudOk = result.grading.flatMap((row) => (row.cloud.status === "ok" ? [{ marks: row.cloud.marks, ref: row.referenceMarks }] : []));

  const hint = (arm: "device" | "cloud") => {
    const ok = result.hints.flatMap((row) => (row[arm].status === "ok" ? [row[arm] as { revealsAnswer: boolean }] : []));
    return { of: ok.length, revealing: ok.filter((h) => h.revealsAnswer).length };
  };

  const deviceRuns = [...result.grading.map((r) => r.device), ...result.explain.map((r) => r.device), ...result.hints.map((r) => r.device), ...handwriting.map((r) => r.device), ...(result.search ?? []).map((r) => r.device)];
  const completed = deviceRuns.filter((r) => r.status === "ok").length;

  const notRun: LabSummary["notRun"] = [];
  const note = (arm: Arm, what: "grading" | "explain" | "hints" | "handwriting" | "search", rows: { status: string; why?: string; message?: string }[]) => {
    const counts = new Map<string, number>();
    for (const row of rows) {
      if (row.status === "skipped") counts.set(REASON_TEXT[row.why as SkipReason], (counts.get(REASON_TEXT[row.why as SkipReason]) ?? 0) + 1);
      else if (row.status === "failed") counts.set(row.message ?? "It failed.", (counts.get(row.message ?? "It failed.") ?? 0) + 1);
    }
    for (const [why, count] of counts) notRun.push({ arm, what, why, count });
  };
  for (const which of ["device", "cloud"] as const) {
    note(which, "grading", result.grading.map((r) => r[which]));
    note(which, "explain", result.explain.map((r) => r[which]));
    note(which, "hints", result.hints.map((r) => r[which]));
    note(which, "handwriting", handwriting.map((r) => r[which]));
    note(which, "search", (result.search ?? []).map((r) => r[which]));
  }

  return {
    grading: {
      items: result.grading.length,
      compared: both.length,
      agreeing,
      agreement: both.length === 0 ? null : agreeing / both.length,
      deviceNearReference: { of: deviceOk.length, within: deviceOk.filter((r) => within(r.marks, r.ref)).length },
      cloudNearReference: { of: cloudOk.length, within: cloudOk.filter((r) => within(r.marks, r.ref)).length },
      device: timing(result.grading.map((r) => r.device)),
      cloud: timing(result.grading.map((r) => r.cloud)),
    },
    explain: { device: timing(result.explain.map((r) => r.device)), cloud: timing(result.explain.map((r) => r.cloud)) },
    hints: { device: hint("device"), cloud: hint("cloud") },
    handwriting: { items: handwriting.length, device: handwritingSummary(handwriting, "device"), cloud: handwritingSummary(handwriting, "cloud") },
    search: searchSummary(result.search ?? []),
    deviceShare: { completed, attempted: deviceRuns.length, share: deviceRuns.length === 0 ? null : completed / deviceRuns.length },
    notRun,
  };
}

export const REASON_TEXT: Record<SkipReason, string> = {
  "no-local-model": "This device has no on-device model ready, so these were not run on the device.",
  offline: "You were offline, so these were not run in the cloud.",
  stopped: "The run was stopped before these.",
};
