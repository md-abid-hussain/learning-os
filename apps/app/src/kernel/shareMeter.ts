import { useSyncExternalStore } from "react";
import type { RouteReason, RunTarget, TaskKind, Trace } from "@learning-os/kernel";
import { storage } from "./storage";

/**
 * The on-device share meter: how many finished AI runs ran on this device and how many in the cloud, by day.
 * It only counts the Kernel's traces (where a run actually ran), keeps nothing but counts, and makes no network call.
 */

/** Why a cloud run was in the cloud. `fell-back` means the device was tried and the SDK moved the call to the cloud. */
/** `needs-*` split "needed a cloud feature" by what was needed, so the meter can say "needed a PDF". */
export type CloudReason = RouteReason | "fell-back" | "needs-pdf" | "needs-search" | "needs-tools" | "needs-long-output" | "needs-audio-video";

export interface DayCounts {
  device: number;
  cloud: number;
  /** Runs by task kind, split by where they ran. */
  kinds: Partial<Record<TaskKind, { device: number; cloud: number }>>;
  /** Cloud runs by why they were in the cloud. */
  cloudReasons: Partial<Record<CloudReason, number>>;
}

/** Local calendar day, "YYYY-MM-DD". */
export type DayKey = string;
export type MeterData = Record<DayKey, DayCounts>;

export const METER_KEY = "learningOs.shareMeter.v1";
/** Days kept on this device; the meter shows the last 7. */
export const KEEP_DAYS = 30;
export const WINDOW_DAYS = 7;

export function dayKey(time: number): DayKey {
  const d = new Date(time);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const emptyDay = (): DayCounts => ({ device: 0, cloud: 0, kinds: {}, cloudReasons: {} });

/** Why this trace's cloud run was in the cloud. */
export function cloudReasonOf(trace: Pick<Trace, "fellBack" | "reason" | "needs">): CloudReason {
  // An escalation names its own reason; it is also a fall back from the planned device run, so it is checked first.
  if (trace.reason.startsWith("escalated-")) return trace.reason;
  if (trace.fellBack) return "fell-back";
  if (trace.reason === "needs-cloud-capability") {
    const needs = trace.needs ?? [];
    if (needs.includes("pdf")) return "needs-pdf";
    if (needs.some((n) => n.startsWith("tools."))) return needs.includes("tools.search") ? "needs-search" : "needs-tools";
    if (needs.includes("long-output")) return "needs-long-output";
    if (needs.includes("audio") || needs.includes("video")) return "needs-audio-video";
  }
  return trace.reason;
}

/** Add one finished run. Pure: returns a new object and prunes days older than `KEEP_DAYS`. */
export function recordRun(
  data: MeterData,
  run: { target: RunTarget; kind: TaskKind; fellBack: boolean; reason: RouteReason; needs?: Trace["needs"]; at: number },
): MeterData {
  const key = dayKey(run.at);
  const day = data[key] ?? emptyDay();
  const kind = day.kinds[run.kind] ?? { device: 0, cloud: 0 };
  const next: DayCounts = {
    device: day.device + (run.target === "device" ? 1 : 0),
    cloud: day.cloud + (run.target === "cloud" ? 1 : 0),
    kinds: { ...day.kinds, [run.kind]: { ...kind, [run.target]: kind[run.target] + 1 } },
    cloudReasons: { ...day.cloudReasons },
  };
  if (run.target === "cloud") {
    const reason = cloudReasonOf(run);
    next.cloudReasons[reason] = (next.cloudReasons[reason] ?? 0) + 1;
  }
  return prune({ ...data, [key]: next }, run.at);
}

function prune(data: MeterData, now: number): MeterData {
  const oldest = dayKey(now - (KEEP_DAYS - 1) * 86_400_000);
  return Object.fromEntries(Object.entries(data).filter(([key]) => key >= oldest));
}

export interface MeterSummary {
  total: number;
  device: number;
  cloud: number;
  /** Cloud runs by reason, most first. */
  cloudReasons: { reason: CloudReason; count: number }[];
  /** Runs by task kind, most first. */
  kinds: { kind: TaskKind; device: number; cloud: number }[];
  /** Per day, oldest first, for the last `days` days. */
  days: { day: DayKey; device: number; cloud: number }[];
}

/** Sum the last `days` days up to and including today. */
export function summarize(data: MeterData, now: number, days = WINDOW_DAYS): MeterSummary {
  const keys: DayKey[] = [];
  for (let i = days - 1; i >= 0; i--) keys.push(dayKey(now - i * 86_400_000));
  const reasons = new Map<CloudReason, number>();
  const kinds = new Map<TaskKind, { device: number; cloud: number }>();
  let device = 0;
  let cloud = 0;
  for (const key of keys) {
    const day = data[key];
    if (!day) continue;
    device += day.device;
    cloud += day.cloud;
    for (const [reason, count] of Object.entries(day.cloudReasons) as [CloudReason, number][]) {
      reasons.set(reason, (reasons.get(reason) ?? 0) + count);
    }
    for (const [kind, counts] of Object.entries(day.kinds) as [TaskKind, { device: number; cloud: number }][]) {
      const sum = kinds.get(kind) ?? { device: 0, cloud: 0 };
      kinds.set(kind, { device: sum.device + counts.device, cloud: sum.cloud + counts.cloud });
    }
  }
  return {
    total: device + cloud,
    device,
    cloud,
    cloudReasons: [...reasons].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
    kinds: [...kinds].map(([kind, sums]) => ({ kind, ...sums })).sort((a, b) => b.device + b.cloud - (a.device + a.cloud)),
    days: keys.map((day) => ({ day, device: data[day]?.device ?? 0, cloud: data[day]?.cloud ?? 0 })),
  };
}

/** Read what is stored, tolerating anything: a corrupt or foreign value counts as an empty meter. */
export function parseMeter(raw: string | null): MeterData {
  if (!raw) return {};
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
    const out: MeterData = {};
    for (const [key, day] of Object.entries(value)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || typeof day !== "object" || day === null) continue;
      const d = day as Partial<DayCounts>;
      if (!Number.isFinite(d.device) || !Number.isFinite(d.cloud)) continue;
      out[key] = {
        device: d.device as number,
        cloud: d.cloud as number,
        kinds: typeof d.kinds === "object" && d.kinds ? d.kinds : {},
        cloudReasons: typeof d.cloudReasons === "object" && d.cloudReasons ? d.cloudReasons : {},
      };
    }
    return out;
  } catch {
    return {};
  }
}

// --- Live store -------------------------------------------------------------------------------

let data: MeterData | null = null;
let version = 0;
const listeners = new Set<() => void>();

function current(): MeterData {
  return (data ??= parseMeter(storage.get(METER_KEY)));
}

function changed() {
  version++;
  for (const listener of listeners) listener();
}

/** Count one finished Kernel run. Called from the runtime's trace handler. */
export function recordTrace(trace: Trace): void {
  data = recordRun(current(), {
    target: trace.target,
    kind: trace.kind,
    fellBack: trace.fellBack,
    reason: trace.reason,
    needs: trace.needs,
    at: trace.startedAt,
  });
  storage.set(METER_KEY, JSON.stringify(data));
  changed();
}

/** The meter as the stored traces say it was: metered runs only, within the days kept. Pure. */
export function meterFromTraces(traces: readonly (Pick<Trace, "target" | "kind" | "fellBack" | "reason" | "needs" | "startedAt"> & { metered?: boolean })[]): MeterData {
  let out: MeterData = {};
  for (const t of [...traces].sort((a, b) => a.startedAt - b.startedAt)) {
    if (t.metered === false) continue;
    out = recordRun(out, { target: t.target, kind: t.kind, fellBack: t.fellBack, reason: t.reason, needs: t.needs, at: t.startedAt });
  }
  return out;
}

/** After a restart: this person's counts come from this person's stored traces, so the meter never shows what another person ran on this device. A person with no stored traces keeps what is there. */
export function rebuildMeter(traces: Parameters<typeof meterFromTraces>[0]): void {
  if (traces.length === 0) return;
  // Never below what is counted already: a run made in this page load may not be in the store yet, or its write may have failed.
  const rebuilt = meterFromTraces(traces);
  const merged: MeterData = { ...rebuilt };
  for (const [key, day] of Object.entries(current())) {
    const other = merged[key];
    if (!other || day.device + day.cloud > other.device + other.cloud) merged[key] = day;
  }
  data = merged;
  storage.set(METER_KEY, JSON.stringify(data));
  changed();
}

/** Sign-out: the next person on this device starts at zero. */
export function clearMeter(): void {
  data = {};
  storage.remove(METER_KEY);
  changed();
}

/** The last 7 days, live. Re-renders after every counted run. */
export function useMeter(): MeterSummary {
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => version,
  );
  return summarize(current(), Date.now());
}

/** Cloud runs this device has counted today (local day). Feeds a workspace's advisory daily cloud limit. */
export function cloudRunsToday(now: number): number {
  return current()[dayKey(now)]?.cloud ?? 0;
}

/** Re-render after every counted run. */
export function useMeterVersion(): number {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => version,
  );
}
