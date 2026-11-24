import type { TaskKind, Trace } from "@learning-os/kernel";
import { cloudReasonOf, type CloudReason } from "@/kernel/shareMeter";
import { costAvoidedMicros } from "./costModel";

/**
 * What the Usage screen shows, worked out from the Kernel's traces: where AI runs went, why some used the cloud, how
 * fast answers started and finished, and what the on-device runs would have cost in the cloud. Pure: no storage, no clock.
 */

/** The fewest timed answers before a speed is shown. Below it the screen says "Not enough answers yet". */
export const MIN_TIMED_ANSWERS = 5;

/** The part of a trace the statistics read. */
export type CountedTrace = Pick<
  Trace,
  "kind" | "target" | "fellBack" | "reason" | "needs" | "startedAt" | "firstChunkMs" | "latencyMs" | "inTokensEst" | "outTokensEst" | "tokensEstimated"
>;

export interface Speed {
  /** Answers with a measured time. */
  n: number;
  p50: number | null;
  p90: number | null;
}

export interface UsageStats {
  total: number;
  device: number;
  cloud: number;
  /** Device share of all runs, 0 to 1. Null before any run. */
  share: number | null;
  kinds: { kind: TaskKind; device: number; cloud: number }[];
  /** Cloud runs by why they were in the cloud, most first. */
  cloudReasons: { reason: CloudReason; count: number }[];
  /** Runs the device started and the cloud finished: unusable output, unsure grade, or no first word in time. */
  escalations: { reason: CloudReason; count: number }[];
  /** Time from asking to the first word. Only runs that streamed one are timed. */
  firstWord: { device: Speed; cloud: Speed };
  /** Time from asking to the whole answer. */
  whole: { device: Speed; cloud: Speed };
  /** Estimated cloud cost of the on-device runs, in millionths of a dollar. */
  avoidedMicros: number;
  /** Tokens (in and out) the on-device runs used. */
  deviceTokens: number;
  /** How many on-device runs had token counts the Kernel estimated rather than the SDK reported. */
  estimatedRuns: number;
}

/** Nearest-rank percentile of a list of numbers; null when empty. */
export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))] ?? null;
}

/** A speed is only given with enough answers behind it. */
export function speedOf(values: number[]): Speed {
  const enough = values.length >= MIN_TIMED_ANSWERS;
  return { n: values.length, p50: enough ? percentile(values, 50) : null, p90: enough ? percentile(values, 90) : null };
}

const sortedCounts = (counts: Map<CloudReason, number>) =>
  [...counts].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason));

/** Kinds that are not learner-facing answers: the Kernel lab's probes and the model warm-up. */
const NOT_COUNTED: TaskKind[] = ["probe", "warmup"];

export function summarizeUsage(traces: CountedTrace[], range?: { from: number; to: number }): UsageStats {
  const kinds = new Map<TaskKind, { device: number; cloud: number }>();
  const reasons = new Map<CloudReason, number>();
  const escalations = new Map<CloudReason, number>();
  const first = { device: [] as number[], cloud: [] as number[] };
  const whole = { device: [] as number[], cloud: [] as number[] };
  let device = 0;
  let cloud = 0;
  let avoidedMicros = 0;
  let deviceTokens = 0;
  let estimatedRuns = 0;

  for (const trace of traces) {
    if (NOT_COUNTED.includes(trace.kind)) continue;
    if (range && (trace.startedAt < range.from || trace.startedAt >= range.to)) continue;
    const sum = kinds.get(trace.kind) ?? { device: 0, cloud: 0 };
    kinds.set(trace.kind, { ...sum, [trace.target]: sum[trace.target] + 1 });
    if (trace.firstChunkMs !== null) first[trace.target].push(trace.firstChunkMs);
    whole[trace.target].push(trace.latencyMs);
    if (trace.target === "device") {
      device += 1;
      avoidedMicros += costAvoidedMicros(trace.inTokensEst, trace.outTokensEst);
      deviceTokens += trace.inTokensEst + trace.outTokensEst;
      if (trace.tokensEstimated) estimatedRuns += 1;
      continue;
    }
    cloud += 1;
    const reason = cloudReasonOf(trace);
    reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
    if (reason.startsWith("escalated-")) escalations.set(reason, (escalations.get(reason) ?? 0) + 1);
  }

  const total = device + cloud;
  return {
    total,
    device,
    cloud,
    share: total === 0 ? null : device / total,
    kinds: [...kinds].map(([kind, sums]) => ({ kind, ...sums })).sort((a, b) => b.device + b.cloud - (a.device + a.cloud) || a.kind.localeCompare(b.kind)),
    cloudReasons: sortedCounts(reasons),
    escalations: sortedCounts(escalations),
    firstWord: { device: speedOf(first.device), cloud: speedOf(first.cloud) },
    whole: { device: speedOf(whole.device), cloud: speedOf(whole.cloud) },
    avoidedMicros,
    deviceTokens,
    estimatedRuns,
  };
}
