import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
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

/** Usage on this device: where the AI ran, how fast, why anything went to the cloud, and what the device kept off the cloud's bill (the assumption is printed). */
export function UsageTab() {
  const traces = useTraces();
  const [days, setDays] = useState<number>(7);
  const stats = useMemo(() => {
    const to = Date.now() + 1;
    return summarizeUsage(traces ?? [], { from: to - days * DAY, to });
  }, [traces, days]);
  if (traces === null) return <p className="text-ink-2">Loading…</p>;

  return (
    <div className="flex flex-col gap-6">
      <div role="group" aria-label="Period" className="inline-flex w-fit rounded-[8px] bg-surface-2 p-0.5">
        {PERIODS.map((p) => (
          <button
            key={p.days}
            type="button"
            aria-pressed={days === p.days}
            onClick={() => setDays(p.days)}
            className={cn("h-7 whitespace-nowrap rounded-[6px] px-3 text-small font-medium", days === p.days ? "bg-surface text-ink shadow-[0_1px_2px_rgb(16_17_20/.08)]" : "text-ink-2 hover:text-ink")}
          >
            {p.label}
          </button>
        ))}
      </div>

      {stats.total === 0 ? (
        <div className="flex flex-col items-start gap-3 rounded-[12px] border border-dashed border-line p-6">
          <p className="text-ink-2">Nothing has run in this period. Ask something on Home and it shows up here, marked Device or Cloud.</p>
          <Button asChild variant="outline" size="sm">
            <Link to="/settings/device?tab=compare" replace>Try Compare</Link>
          </Button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 min-[900px]:grid-cols-4">
            <div className="flex flex-col gap-1 rounded-[12px] border border-line bg-surface p-4">
              <span className="text-small text-ink-2">AI calls</span>
              <span className="text-h1 tabular-nums">
                {stats.total}
              </span>
            </div>
            <div className="flex flex-col gap-1 rounded-[12px] border border-line bg-surface p-4">
              <span className="text-small text-ink-2">Stayed on this device</span>
              <span className="text-h1 tabular-nums">
                {Math.round((stats.share ?? 0) * 100)}%
              </span>
              <span className="text-small text-ink-2">{stats.device} of {stats.total}</span>
            </div>
            <div className="flex flex-col gap-1 rounded-[12px] border border-line bg-surface p-4">
              <span className="text-small text-ink-2">Cloud calls</span>
              <span className="text-h1 tabular-nums">
                {stats.cloud}
              </span>
            </div>
            <div className="flex flex-col gap-1 rounded-[12px] border border-line bg-surface p-4">
              <span className="text-small text-ink-2">Kept off the cloud</span>
              <span className="whitespace-nowrap text-h1 tabular-nums">{formatMicros(stats.avoidedMicros).replace("less than ", "under ")}</span>
              <span className="text-small text-ink-2">{stats.deviceTokens.toLocaleString()} tokens</span>
            </div>
          </div>

          <div className="flex h-3 overflow-hidden rounded-full bg-surface-2" role="img" aria-label={`${stats.device} on this device, ${stats.cloud} in the cloud`}>
            <div className="bg-device" style={{ width: `${(stats.share ?? 0) * 100}%` }} />
            <div className="bg-cloud" style={{ width: `${(1 - (stats.share ?? 0)) * 100}%` }} />
          </div>

          <div className="grid gap-4 min-[900px]:grid-cols-2">
            <section className="flex flex-col gap-2 rounded-[12px] border border-line p-4">
              <h3 className="text-h3">Time to the first word</h3>
              <p className="flex gap-2 text-body"><span className="text-device">Device</span><span>{speed(stats.firstWord.device)}</span></p>
              <p className="flex gap-2 text-body"><span className="text-cloud">Cloud</span><span>{speed(stats.firstWord.cloud)}</span></p>
            </section>
            <section className="flex flex-col gap-2 rounded-[12px] border border-line p-4">
              <h3 className="text-h3">Time to the whole answer</h3>
              <p className="flex gap-2 text-body"><span className="text-device">Device</span><span>{speed(stats.whole.device)}</span></p>
              <p className="flex gap-2 text-body"><span className="text-cloud">Cloud</span><span>{speed(stats.whole.cloud)}</span></p>
            </section>
          </div>

          {stats.cloudReasons.length > 0 && (
            <section className="flex flex-col gap-2 rounded-[12px] border border-line p-4">
              <h3 className="text-h3">Why calls used the cloud</h3>
              <ul className="flex flex-col gap-1.5">
                {stats.cloudReasons.map((r) => (
                  <li key={r.reason} className="flex justify-between gap-3 text-body">
                    <span>{r.reason.replace(/-/g, " ")}</span>
                    <span className="tabular-nums text-ink-2">{r.count}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="flex flex-col gap-2 rounded-[12px] border border-line p-4">
            <h3 className="text-h3">By kind of task</h3>
            <ul className="flex flex-col gap-1.5">
              {stats.kinds.slice(0, 12).map((k) => (
                <li key={k.kind} className="flex items-center gap-3 text-body">
                  <span className="w-44 shrink-0">{kindLabel(k.kind)}</span>
                  <span className="flex h-2 flex-1 overflow-hidden rounded-full bg-surface-2">
                    <span className={cn("bg-device")} style={{ width: `${(k.device / Math.max(1, k.device + k.cloud)) * 100}%` }} />
                    <span className="bg-cloud" style={{ width: `${(k.cloud / Math.max(1, k.device + k.cloud)) * 100}%` }} />
                  </span>
                  <span className="w-16 shrink-0 text-right tabular-nums text-ink-2">{k.device + k.cloud}</span>
                </li>
              ))}
            </ul>
          </section>
          <p className="text-small text-ink-2">{COST_ASSUMPTION}</p>
        </>
      )}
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
