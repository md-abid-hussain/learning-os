import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { getKernelStore, useRuntime } from "@/ai/runtime";
import type { StoredTrace } from "@/ai/kernelStore";
import { Button } from "@/components/ui/button";
import { useTitle } from "@/lib/useTitle";
import { summarizeUsage } from "@/usage/usageStats";
import { UsageReport } from "@/usage/UsageReport";
import { Page, PageHead } from "./Page";

const DAY = 86_400_000;
const PERIODS = [
  { days: 7, label: "Last 7 days" },
  { days: 30, label: "Last 30 days" },
] as const;

/** This device's metered traces, from the device's own store; reloaded when a new run finishes. */
function useDeviceTraces(): StoredTrace[] | null {
  const runtime = useRuntime();
  const [traces, setTraces] = useState<StoredTrace[] | null>(null);
  const latest = runtime.traces[0]?.taskId;
  useEffect(() => {
    let alive = true;
    const store = getKernelStore();
    if (!store) {
      setTraces([]);
      return;
    }
    void store.traces().then((rows) => alive && setTraces(rows.filter((row) => row.metered)));
    return () => {
      alive = false;
    };
  }, [latest]);
  return traces;
}

/**
 * Usage on this device. Learners see where their own AI tasks ran and how fast; an owner or admin also sees the
 * estimated cloud cost the device kept off the bill, with the assumption stated (`showMoney`).
 */
export function Usage({ showMoney = false, title = "Your usage", above }: { showMoney?: boolean; title?: string; above?: ReactNode }) {
  useTitle(title);
  const traces = useDeviceTraces();
  const [days, setDays] = useState<number>(7);
  // The period counts back from now; it is worked out when the traces or the period change, not on every render.
  const stats = useMemo(() => {
    const to = Date.now() + 1;
    return summarizeUsage(traces ?? [], { from: to - days * DAY, to });
  }, [traces, days]);

  return (
    <Page>
      <PageHead
        title={title}
        sub={showMoney ? "This device · estimated from task traces" : "AI tasks on this device, from the record the app keeps here."}
        action={
          <div role="group" aria-label="Period" className="flex gap-2">
            {PERIODS.map((p) => (
              <Button key={p.days} variant={days === p.days ? "default" : "outline"} aria-pressed={days === p.days} onClick={() => setDays(p.days)} className="pointer-coarse:h-11">
                {p.label}
              </Button>
            ))}
          </div>
        }
      />
      {above}
      {above && <h2 className="font-display text-title-s font-semibold">This device</h2>}
      {traces === null ? <p className="text-body text-muted-foreground" role="status">Loading…</p> : <UsageReport stats={stats} showMoney={showMoney} />}
      <p className="text-body">
        <Link to="/settings/hybrid-lab" className="underline underline-offset-4">
          How this was measured
        </Link>
      </p>
    </Page>
  );
}
