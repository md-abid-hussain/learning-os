import { KernelError, StructuredOutputError, type Kernel } from "@learning-os/kernel";
import { friendlyError } from "@/jobs/labels";
import { gradeAnswer } from "@/features/study/lib/grading";
import { corpus, questionOf, type Arm, type LabEnv, type LabProgress } from "./hybridLab";

/**
 * The grading measurement (MD-394): the fixed answer set of the Hybrid Lab corpus graded again and again on each arm, so the
 * rate of unusable output, the repairs, the tokens and the first-word time are counted rather than guessed. It makes every call
 * through the Kernel (`gradeAnswer`, so the same schema, repair and routing as the Practice screen) and adds no AI path. The
 * device arm is kept on the device and the cloud arm is sent to the cloud on purpose; an arm that cannot run is recorded as
 * skipped with the reason, never filled in. Results become a Markdown table for `docs/validation/`.
 */

export const DEFAULT_RUNS = 20;

export type FailureKind = "INVALID_JSON" | "SCHEMA_MISMATCH" | "KERNEL_REFUSED" | "OTHER";

export interface MeasureRun {
  /** 1-based run number within the arm. */
  n: number;
  itemId: string;
  /** What a person marked the answer, out of `available`. */
  referenceMarks: number;
  available: number;
  status: "ok" | "failed";
  marks?: number;
  confidence?: number;
  /** The first answer was unusable and a repair or a move to the cloud produced the grade. */
  repaired?: boolean;
  /** Model calls this run took (1 when the first answer was usable). */
  calls?: number;
  inTokens?: number;
  outTokens?: number;
  firstChunkMs?: number | null;
  totalMs?: number;
  failure?: { kind: FailureKind; /** The failure was a criterion id repeated with different marks. */ duplicateIds: boolean; message: string };
}

export type ArmRuns = { status: "ran"; runs: MeasureRun[] } | { status: "skipped"; why: "no-local-model" | "offline" | "stopped" };

export interface GradingMeasurement {
  startedAt: number;
  finishedAt: number;
  runsPerArm: number;
  device: ArmRuns;
  cloud: ArmRuns;
}

export interface MeasureOptions {
  env: LabEnv;
  runs?: number;
  signal?: AbortSignal;
  onProgress?: (progress: LabProgress) => void;
  now?: () => number;
  /** Wraps the whole run (the app keeps lab runs out of the share meter). */
  wrap?: <T>(work: () => Promise<T>) => Promise<T>;
}

function classify(error: unknown): NonNullable<MeasureRun["failure"]> {
  if (error instanceof StructuredOutputError) {
    return { kind: error.code, duplicateIds: /appears twice/.test(error.issues), message: error.issues.split("\n")[0] ?? error.message };
  }
  if (error instanceof KernelError) return { kind: "KERNEL_REFUSED", duplicateIds: false, message: `The Kernel refused it (${error.code}).` };
  return { kind: "OTHER", duplicateIds: false, message: error instanceof Error && error.message ? friendlyError(error.message) : "It did not finish." };
}

/** Grade the corpus answers `runs` times on one arm, cycling through the fixed set in order. */
async function measureArm(kernel: Kernel, which: Arm, runs: number, options: MeasureOptions, step: (label: string) => void, finish: () => void): Promise<MeasureRun[]> {
  const out: MeasureRun[] = [];
  const items = corpus.grading;
  for (let n = 1; n <= runs; n += 1) {
    const item = items[(n - 1) % items.length]!;
    const available = item.criteria.reduce((sum, c) => sum + c.marks, 0);
    const base = { n, itemId: item.id, referenceMarks: item.referenceMarks, available };
    step(`${which === "device" ? "On this device" : "In the cloud"}: run ${n} of ${runs} ("${item.id}")`);
    try {
      const result = await gradeAnswer(kernel, questionOf(item), item.answer, { language: "en", signal: options.signal, ...(which === "device" ? { privacy: "device-only" as const } : { cloud: true }) });
      if (result.status !== "done") throw new Error(result.status === "stayed" ? "The cloud check was not allowed here." : "It was queued instead of run.");
      // An arm only counts when the trace says it ran there: a cloud answer is never recorded as an on-device one.
      if (result.trace.target !== which) {
        out.push({ ...base, status: "failed", failure: { kind: "OTHER", duplicateIds: false, message: `It ran ${result.trace.target === "device" ? "on the device" : "in the cloud"}, so it is not counted for this arm.` } });
      } else {
        out.push({
          ...base,
          status: "ok",
          marks: result.grade.earned,
          confidence: result.grade.confidence,
          repaired: result.repaired,
          calls: result.usage.calls,
          inTokens: result.usage.inTokens,
          outTokens: result.usage.outTokens,
          firstChunkMs: result.trace.firstChunkMs,
          totalMs: result.trace.latencyMs,
        });
      }
    } catch (error) {
      if (options.signal?.aborted) break;
      out.push({ ...base, status: "failed", failure: classify(error) });
    }
    finish();
  }
  return out;
}

/** Run the measurement on both arms. Never throws for a run's failure. */
export async function runGradingMeasurement(kernel: Kernel, options: MeasureOptions): Promise<GradingMeasurement> {
  const runs = options.runs ?? DEFAULT_RUNS;
  const now = options.now ?? Date.now;
  const wrap = options.wrap ?? (<T,>(work: () => Promise<T>) => work());
  let done = 0;
  const total = runs * 2;
  const step = (label: string) => options.onProgress?.({ done, total, label });
  const finish = () => {
    done += 1;
  };
  return wrap(async () => {
    const startedAt = now();
    const arms: Record<Arm, ArmRuns> = { device: { status: "skipped", why: "stopped" }, cloud: { status: "skipped", why: "stopped" } };
    for (const which of ["device", "cloud"] as const) {
      if (options.signal?.aborted) break;
      if (which === "device" && !options.env.deviceReady) arms.device = { status: "skipped", why: "no-local-model" };
      else if (which === "cloud" && !options.env.online) arms.cloud = { status: "skipped", why: "offline" };
      else arms[which] = { status: "ran", runs: await measureArm(kernel, which, runs, options, step, finish) };
    }
    return { startedAt, finishedAt: now(), runsPerArm: runs, device: arms.device, cloud: arms.cloud };
  });
}

// --- Summary -----------------------------------------------------------------------------------

export interface ArmSummary {
  attempted: number;
  completed: number;
  invalidJson: number;
  schemaMismatch: number;
  duplicateIdFailures: number;
  otherFailures: number;
  /** Runs whose first answer was unusable but whose repair (or move to the cloud) gave a grade. */
  repaired: number;
  /** Failed runs as a share of attempted runs. */
  failureRate: number | null;
  inTokens: number;
  outTokens: number;
  medianFirstChunkMs: number | null;
  p90FirstChunkMs: number | null;
  medianTotalMs: number | null;
  /** Completed runs whose marks were within one of the person's. */
  withinOne: number;
}

const percentile = (values: number[], p: number): number | null => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)]!;
};

export function summarizeArm(runs: MeasureRun[]): ArmSummary {
  const ok = runs.filter((r) => r.status === "ok");
  const failed = runs.filter((r) => r.status === "failed");
  const first = ok.flatMap((r) => (typeof r.firstChunkMs === "number" ? [r.firstChunkMs] : []));
  const total = ok.flatMap((r) => (typeof r.totalMs === "number" ? [r.totalMs] : []));
  return {
    attempted: runs.length,
    completed: ok.length,
    invalidJson: failed.filter((r) => r.failure?.kind === "INVALID_JSON").length,
    schemaMismatch: failed.filter((r) => r.failure?.kind === "SCHEMA_MISMATCH").length,
    duplicateIdFailures: failed.filter((r) => r.failure?.duplicateIds).length,
    otherFailures: failed.filter((r) => r.failure?.kind === "KERNEL_REFUSED" || r.failure?.kind === "OTHER").length,
    repaired: ok.filter((r) => r.repaired).length,
    failureRate: runs.length === 0 ? null : failed.length / runs.length,
    inTokens: runs.reduce((sum, r) => sum + (r.inTokens ?? 0), 0),
    outTokens: runs.reduce((sum, r) => sum + (r.outTokens ?? 0), 0),
    medianFirstChunkMs: percentile(first, 0.5),
    p90FirstChunkMs: percentile(first, 0.9),
    medianTotalMs: percentile(total, 0.5),
    withinOne: ok.filter((r) => Math.abs((r.marks ?? 0) - r.referenceMarks) <= 1).length,
  };
}

// --- The table ---------------------------------------------------------------------------------

const ms = (v: number | null) => (v === null ? "n/a" : v < 1000 ? `${Math.round(v)} ms` : `${(v / 1000).toFixed(1)} s`);
const pct = (v: number | null) => (v === null ? "n/a" : `${Math.round(v * 100)}%`);
const REASON: Record<"no-local-model" | "offline" | "stopped", string> = { "no-local-model": "no on-device model was ready", offline: "the browser was offline", stopped: "the run was stopped" };

/** The ids of the partial-credit answers a person gave half marks or so: every item whose id ends "-part". */
export const PARTIAL_IDS = corpus.grading.filter((g) => g.id.endsWith("-part")).map((g) => g.id);

/** The measurement as the Markdown that goes into `docs/validation/`. */
export function renderMeasurementMarkdown(m: GradingMeasurement, meta: { model?: string; note?: string } = {}): string {
  const date = new Date(m.finishedAt).toISOString().slice(0, 10);
  const lines: string[] = [];
  lines.push(`# Grading measurement, ${date}`, "");
  lines.push(`${m.runsPerArm} grading runs per arm over the Hybrid Lab's fixed answer set (${corpus.grading.length} answers, in order, cycling if more runs are asked for), through the Kernel with the same schema, repair and routing as Practice. Started ${new Date(m.startedAt).toISOString()}, finished ${new Date(m.finishedAt).toISOString()}.${meta.model ? ` Model: ${meta.model}.` : ""}${meta.note ? ` ${meta.note}` : ""}`, "");
  const arms = [
    ["On this device", m.device],
    ["In the cloud", m.cloud],
  ] as const;
  const summaries = arms.map(([, a]) => (a.status === "ran" ? summarizeArm(a.runs) : null));
  lines.push("## Reliability", "", "| | On this device | In the cloud |", "|---|---|---|");
  const row = (label: string, get: (s: ArmSummary) => string) => lines.push(`| ${label} | ${summaries.map((s, i) => (s ? get(s) : `not run (${REASON[(arms[i]![1] as { why: keyof typeof REASON }).why]})`)).join(" | ")} |`);
  row("Runs completed", (s) => `${s.completed} of ${s.attempted}`);
  row("Failed runs (no usable grade)", (s) => `${s.attempted - s.completed} (${pct(s.failureRate)})`);
  row("INVALID_JSON failures", (s) => String(s.invalidJson));
  row("SCHEMA_MISMATCH failures", (s) => String(s.schemaMismatch));
  row("of which: a criterion id repeated with different marks", (s) => String(s.duplicateIdFailures));
  row("Other failures (refused, offline, ran on the other arm)", (s) => String(s.otherFailures));
  row("Repaired (first answer unusable, a retry gave the grade)", (s) => String(s.repaired));
  row("Input / output tokens (all calls, repairs included)", (s) => `${s.inTokens} / ${s.outTokens}`);
  row("First word (median / 90th percentile)", (s) => `${ms(s.medianFirstChunkMs)} / ${ms(s.p90FirstChunkMs)}`);
  row("Whole answer (median)", (s) => ms(s.medianTotalMs));
  row("Marks within one of a person's", (s) => `${s.withinOne} of ${s.completed}`);

  lines.push("", "## Partial-credit answers, device against a person", "", "| Answer | Person | Device | Cloud |", "|---|---|---|---|");
  for (const id of PARTIAL_IDS) {
    const cell = (a: ArmRuns) => {
      if (a.status !== "ran") return "not run";
      const run = a.runs.find((r) => r.itemId === id);
      if (!run) return "not run";
      return run.status === "ok" ? `${run.marks} of ${run.available}` : `failed (${run.failure?.kind})`;
    };
    const any = [m.device, m.cloud].flatMap((a) => (a.status === "ran" ? a.runs.filter((r) => r.itemId === id) : []))[0];
    lines.push(`| ${id} | ${any ? `${any.referenceMarks} of ${any.available}` : "n/a"} | ${cell(m.device)} | ${cell(m.cloud)} |`);
  }

  const failures = arms.flatMap(([name, a]) => (a.status === "ran" ? a.runs.filter((r) => r.status === "failed").map((r) => ({ name, r })) : []));
  if (failures.length > 0) {
    lines.push("", "## Failed runs", "", "| Arm | Run | Answer | Failure | What |", "|---|---|---|---|---|");
    for (const { name, r } of failures) lines.push(`| ${name} | ${r.n} | ${r.itemId} | ${r.failure?.kind ?? "OTHER"} | ${(r.failure?.message ?? "").replace(/\|/g, "/").slice(0, 120)} |`);
  }
  lines.push("");
  return lines.join("\n");
}
