import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { Cloud, Laptop } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { useRoute } from "@/features/route/useRoute";
import { formatMs } from "@/features/route/model";
import { getKernelStore, getModelRoutes, useRuntime } from "@/kernel/runtime";
import type { KernelStore, StoredTrace } from "@/kernel/kernelStore";
import { cn } from "@/lib/utils";
import { COST_ASSUMPTION, formatMicros } from "../lib/costModel";
import { MIN_TIMED_ANSWERS, summarizeUsage, type Speed } from "../lib/usageStats";
import { kindLabel } from "@/features/route/model";

const DAY = 86_400_000;
const PERIODS = [
  { days: 7, label: "7 days" },
  { days: 30, label: "30 days" },
] as const;

/**
 * The traces last read from the store, and which store they came from. Opening Usage again (after another Lab tab) starts from
 * these instead of from nothing, so the numbers do not flash to "0" while the store is read again, and they are never another
 * person's: a different store (a sign-out and sign-in) discards them.
 */
let cache: { store: KernelStore; traces: StoredTrace[] } | null = null;
const cachedFor = (store: KernelStore | null): StoredTrace[] | null => (store && cache?.store === store ? cache.traces : null);

/** How often, and how many times, to look for the store when it is not open yet (it opens when the person's session starts). */
const STORE_POLL_MS = 250;
const STORE_POLL_TRIES = 20;

function useTraces(): StoredTrace[] | null {
  const runtime = useRuntime();
  const [traces, setTraces] = useState<StoredTrace[] | null>(() => cachedFor(getKernelStore()));
  const [tries, setTries] = useState(0);
  const latest = runtime.traces[0]?.taskId;
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const store = getKernelStore();
    if (!store) {
      // Not open yet: wait for it rather than reporting an empty week. Only after a while with no store is it empty.
      if (tries < STORE_POLL_TRIES) timer = setTimeout(() => alive && setTries((n) => n + 1), STORE_POLL_MS);
      else setTraces([]);
      return () => {
        alive = false;
        if (timer) clearTimeout(timer);
      };
    }
    void store.traces().then((rows) => {
      const kept = rows.filter((r) => r.metered);
      cache = { store, traces: kept };
      if (alive) setTraces(kept);
    });
    return () => {
      alive = false;
    };
  }, [latest, tries]);
  return traces;
}

const speed = (s: Speed) => (s.n < MIN_TIMED_ANSWERS ? `Not enough answers yet (${s.n} of ${MIN_TIMED_ANSWERS})` : `${s.p50 === null ? "n/a" : formatMs(s.p50)} typical, ${s.p90 === null ? "n/a" : formatMs(s.p90)} slowest tenth`);

/** Raw Kernel reasons as people say them (mockup DeviceCloud). Anything not listed falls back to its words. */
const REASON_LABEL: Record<string, string> = {
  "needs-cloud-capability": "Cloud-only task",
  "needs-search": "Web search",
  "needs-long-output": "Long answer",
  "too-large-for-device": "Too large for the device",
  "escalated-low-confidence": "Device unsure of a mark",
  "fell-back": "Fell back to the cloud",
  "device-too-slow": "Device too slow",
  "set-to-cloud": "Set to the cloud",
  "no-local-model": "No model on this device",
  "local-model-not-ready": "Device model not ready",
  "escalated-invalid-output": "Device answer not usable",
  "escalated-no-first-word": "Device too slow to start",
  "escalated-device-start": "Device model would not start",
};
export const reasonLabel = (reason: string) => REASON_LABEL[reason] ?? reason.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase());

/** The period Usage covers, chosen beside the tabs. */
export const USAGE_PERIODS = PERIODS;

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-wrap justify-between gap-x-4 gap-y-0.5 border-t border-line px-4 py-2.5">
      <dt className="text-ink-2">{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

function Status({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <Chip tone={ok ? "success" : "neutral"} className="shrink-0">
      <span aria-hidden="true" className={cn("size-1.5 rounded-full", ok ? "bg-success" : "bg-ink-2")} />
      {children}
    </Chip>
  );
}

/** Usage on this device (mockup DeviceCloud): the split, a panel each for the device and the cloud, by kind of task, why calls used the cloud, and the cost assumption. */
export function UsageTab({ days = 7 }: { days?: number }) {
  const traces = useTraces();
  const runtime = useRuntime();
  const { allowance } = useRoute();
  const stats = useMemo(() => {
    const to = Date.now() + 1;
    return summarizeUsage(traces ?? [], { from: to - days * DAY, to });
  }, [traces, days]);
  if (traces === null) return <p className="text-ink-2">Loading…</p>;
  const share = Math.round((stats.share ?? 0) * 100);
  const deviceReady = runtime.device === "ready";

  return (
    <div className="flex flex-col gap-5">
      {stats.total === 0 ? (
        <div className="flex flex-col items-start gap-3 rounded-[12px] border border-dashed border-line p-6">
          <p className="text-ink-2">Nothing has run in this period. Ask something on Home and it shows up here, marked Device or Cloud.</p>
          <Button asChild variant="outline" size="sm">
            <Link to="/settings/device?tab=compare" replace>Try Compare</Link>
          </Button>
        </div>
      ) : (
        <section aria-labelledby="split-h" className="flex flex-col gap-2.5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 id="split-h" className="text-h3">
              {stats.total} AI {stats.total === 1 ? "call" : "calls"} in {days} days
            </h2>
            <span className="flex flex-wrap gap-x-4 gap-y-1 text-caption text-ink-2">
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><span aria-hidden="true" className="size-2 rounded-[2px] bg-device" />{stats.device} on this device</span>
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><span aria-hidden="true" className="size-2 rounded-[2px] bg-cloud" />{stats.cloud} in the cloud</span>
            </span>
          </div>
          <div role="img" aria-label={`${stats.device} on this device, ${stats.cloud} in the cloud`} className="flex h-2 gap-0.5 overflow-hidden rounded-[4px]">
            {stats.device > 0 && <span className="bg-device" style={{ width: `${(stats.share ?? 0) * 100}%` }} />}
            {stats.cloud > 0 && <span className="flex-1 bg-cloud" />}
          </div>
        </section>
      )}

      <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr))]">
        <section aria-labelledby="dev-h" className="overflow-hidden rounded-[12px] border border-line">
          <div className="flex items-start gap-2.5 px-4 pt-3.5">
            <span className="grid size-7 shrink-0 place-items-center rounded-[7px] bg-device-soft text-device"><Laptop aria-hidden="true" className="size-4" /></span>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <h2 id="dev-h" className="text-body font-semibold">This device</h2>
              <span className="text-caption text-ink-2">Gemma 4. Runs here, private, works offline.</span>
            </div>
            <Status ok={deviceReady}>{deviceReady ? "Model ready" : runtime.device === "downloading" ? "Setting up" : "No model"}</Status>
          </div>
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 px-4 pb-3.5 pt-3">
            <span className="text-h1 tabular-nums text-device">{share}%</span>
            <span className="text-small text-ink-2">stayed here, {stats.device} of {stats.total} calls</span>
          </div>
          <dl className="text-small">
            <Stat label="First word" value={speed(stats.firstWord.device)} />
            <Stat label="Whole answer" value={speed(stats.whole.device)} />
            <Stat label="Kept off the cloud" value={`${formatMicros(stats.avoidedMicros).replace("less than ", "under ")}, ${stats.deviceTokens.toLocaleString()} tokens`} />
          </dl>
        </section>
        <section aria-labelledby="cloud-h" className="overflow-hidden rounded-[12px] border border-line">
          <div className="flex items-start gap-2.5 px-4 pt-3.5">
            <span className="grid size-7 shrink-0 place-items-center rounded-[7px] bg-cloud-soft text-cloud"><Cloud aria-hidden="true" className="size-4" /></span>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <h2 id="cloud-h" className="text-body font-semibold">Cloud</h2>
              <span className="text-caption text-ink-2">Gemini. Larger, needs a connection.</span>
            </div>
            <Status ok={runtime.online}>{runtime.online ? "Online" : "Offline"}</Status>
          </div>
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 px-4 pb-3.5 pt-3">
            <span className="text-h1 tabular-nums text-cloud">{stats.cloud}</span>
            <span className="text-small text-ink-2">{stats.cloud === 1 ? "call used" : "calls used"} the cloud</span>
          </div>
          <dl className="text-small">
            <Stat label="First word" value={speed(stats.firstWord.cloud)} />
            <Stat label="Whole answer" value={speed(stats.whole.cloud)} />
            <div className="flex flex-col gap-1.5 border-t border-line px-4 py-2.5">
              <div className="flex flex-wrap justify-between gap-x-4 gap-y-0.5">
                <dt className="text-ink-2">Allowance today</dt>
                <dd className="tabular-nums">{allowance.left} of {allowance.limit} calls left</dd>
              </div>
              <span aria-hidden="true" className="block h-1 rounded-[2px] bg-surface-2">
                <span className="block h-1 rounded-[2px] bg-cloud" style={{ width: `${Math.min(100, (allowance.used / Math.max(1, allowance.limit)) * 100)}%` }} />
              </span>
              <span className="text-caption text-ink-2">Starts again at midnight. Counted on this device.</span>
            </div>
          </dl>
        </section>
      </div>

      {stats.total > 0 && (
        <div className="flex flex-wrap items-start gap-6">
          <section aria-labelledby="kind-h" className="flex min-w-0 flex-[999_1_520px] flex-col gap-2.5">
            <h2 id="kind-h" className="text-h3">By kind of task</h2>
            <ul className="divide-y divide-line overflow-hidden rounded-[12px] border border-line">
              {stats.kinds.slice(0, 12).map((k) => {
                const all = Math.max(1, k.device + k.cloud);
                return (
                  <li key={k.kind} className="flex items-center gap-3 px-4 py-[9px] text-small">
                    <span className="min-w-0 flex-[0_1_150px] truncate">{kindLabel(k.kind)}</span>
                    <span role="img" aria-label={`${k.device} on this device, ${k.cloud} in the cloud`} className="flex h-1.5 min-w-[60px] flex-[1_1_120px] overflow-hidden rounded-[3px] bg-surface-2">
                      <span className="bg-device" style={{ width: `${(k.device / all) * 100}%` }} />
                      <span className="bg-cloud" style={{ width: `${(k.cloud / all) * 100}%` }} />
                    </span>
                    <span className="flex-[0_0_36px] text-right tabular-nums text-ink-2">{k.device + k.cloud}</span>
                  </li>
                );
              })}
            </ul>
          </section>
          {stats.cloudReasons.length > 0 && (
            <section aria-labelledby="why-h" className="flex min-w-0 flex-[1_1_260px] flex-col gap-2.5">
              <h2 id="why-h" className="text-h3">Why calls used the cloud</h2>
              <ul className="divide-y divide-line overflow-hidden rounded-[12px] border border-line">
                {stats.cloudReasons.map((r) => (
                  <li key={r.reason} className="flex items-baseline justify-between gap-3 px-3.5 py-[9px] text-small">
                    <span className="min-w-0">{reasonLabel(r.reason)}</span>
                    <span className="shrink-0 tabular-nums text-ink-2">{r.count}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
      <p className="max-w-[720px] text-caption text-ink-2">{COST_ASSUMPTION}</p>
      {import.meta.env.DEV && <CloudRoutes />}
    </div>
  );
}

/** Development only: which project and model each cloud class uses right now ("credits" is the quota project). */
function CloudRoutes() {
  const routes = getModelRoutes();
  if (!routes) return null;
  return (
    <section aria-label="Cloud routes" className="flex flex-col gap-1.5 rounded-[12px] border border-dashed border-line p-4 text-small">
      <h2 className="font-medium">Cloud routes (development)</h2>
      <ul className="flex flex-col gap-1">
        {Object.entries(routes).map(([cls, r]) => (
          <li key={cls} className="flex flex-wrap gap-x-3 tabular-nums">
            <span className="w-24 text-ink-2">{cls}</span>
            <span className={r.project === "credits" ? "text-cloud" : "text-ink-2"}>{r.project}</span>
            <span>{r.model}</span>
            {r.fallbackFrom && <span className="text-ink-2">(stands in for {r.fallbackFrom})</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}
