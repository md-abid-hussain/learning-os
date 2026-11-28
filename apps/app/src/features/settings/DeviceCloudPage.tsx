import { useState } from "react";
import { useSearchParams } from "react-router";
import { Segmented } from "@/components/ui/segmented";
import { useTitle } from "@/lib/useTitle";
import { cn } from "@/lib/utils";
import { Benchmark } from "@/features/lab/ui/Benchmark";
import { Compare } from "@/features/lab/ui/Compare";
import { DeviceTab } from "@/features/lab/ui/DeviceTab";
import { USAGE_PERIODS, UsageTab } from "@/features/lab/ui/UsageTab";

const TABS = [
  { id: "usage", label: "Usage", blurb: "Where your AI ran, and how fast." },
  { id: "compare", label: "Compare", blurb: "One prompt, both ways, side by side." },
  { id: "benchmark", label: "Benchmark", blurb: "Marking, explaining, hints and search on both." },
  { id: "device", label: "Device", blurb: "Is this device ready to tutor offline?" },
] as const;
type TabId = (typeof TABS)[number]["id"];

/**
 * Settings → Device and cloud: the Kernel made visible (usage, a side-by-side run, a benchmark and the device's readiness).
 * These were the Lab's tabs; the Lab is now a hands-on page for learners (plan C13, D3). Old `/lab?tab=` links land here.
 */
export function Component() {
  useTitle("Device and cloud", "Settings");
  const [params, setParams] = useSearchParams();
  const tab: TabId = TABS.find((t) => t.id === params.get("tab"))?.id ?? "usage";
  const current = TABS.find((t) => t.id === tab)!;
  const [days, setDays] = useState<string>("7");
  return (
    <div className="mx-auto flex w-full max-w-[1040px] flex-col gap-5">
      <header className="flex flex-col gap-1">
        <h1 className="text-h1">Device and cloud</h1>
        <p className="text-small text-ink-2">{current.blurb}</p>
      </header>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <div role="tablist" aria-label="Device and cloud" className="inline-flex w-fit flex-wrap rounded-[8px] bg-surface-2 p-0.5">
        {TABS.map((t) => (
          <button key={t.id} id={`dc-tab-${t.id}`} type="button" role="tab" aria-selected={tab === t.id} aria-controls="dc-panel" tabIndex={tab === t.id ? 0 : -1} onClick={() => setParams({ tab: t.id }, { replace: true })} className={cn("h-7 whitespace-nowrap rounded-[6px] px-3 text-small font-medium", tab === t.id ? "bg-surface text-ink shadow-[0_1px_2px_rgb(16_17_20/.08)]" : "text-ink-2 hover:text-ink")}>
            {t.label}
          </button>
        ))}
      </div>
      {tab === "usage" && <Segmented label="Period" value={days} onChange={setDays} options={USAGE_PERIODS.map((p) => ({ value: String(p.days), label: p.label }))} className="ml-auto" />}
      </div>
      <div role="tabpanel" id="dc-panel" aria-labelledby={`dc-tab-${tab}`}>
        {tab === "usage" && <UsageTab days={Number(days)} />}
        {tab === "compare" && <Compare />}
        {tab === "benchmark" && <Benchmark />}
        {tab === "device" && <DeviceTab />}
      </div>
    </div>
  );
}
