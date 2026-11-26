import { useSearchParams } from "react-router";
import { Reveal } from "@/components/fx";
import { useTitle } from "@/lib/useTitle";
import { cn } from "@/lib/utils";
import { Benchmark } from "./ui/Benchmark";
import { Compare } from "./ui/Compare";
import { DeviceTab } from "./ui/DeviceTab";
import { RouteLegend } from "./ui/RouteLegend";
import { UsageTab } from "./ui/UsageTab";

const TABS = [
  { id: "usage", label: "Usage", blurb: "Where your AI ran, and how fast." },
  { id: "compare", label: "Compare", blurb: "One prompt, both ways, side by side." },
  { id: "benchmark", label: "Benchmark", blurb: "Marking, explaining, hints and search on both." },
  { id: "device", label: "Device", blurb: "Is this device ready to tutor offline?" },
] as const;
type TabId = (typeof TABS)[number]["id"];

/** The Kernel made visible: usage, a side-by-side run, a benchmark and the device's readiness. Reachable from the route sheet and the account menu. */
export function Component() {
  useTitle("Lab");
  const [params, setParams] = useSearchParams();
  const tab: TabId = TABS.find((t) => t.id === params.get("tab"))?.id ?? "usage";
  const current = TABS.find((t) => t.id === tab)!;
  return (
    <div className="touch-44 flex flex-col gap-6">
      <Reveal as="header" className="flex flex-col gap-2">
        <h1 className="font-serif text-h2 sm:text-h1">Lab</h1>
        <p className="text-body text-ink-2">{current.blurb}</p>
        <RouteLegend />
      </Reveal>
      <div role="tablist" aria-label="Lab" className="flex flex-wrap gap-1.5">
        {TABS.map((t) => (
          <button key={t.id} id={`lab-tab-${t.id}`} type="button" role="tab" aria-selected={tab === t.id} aria-controls="lab-panel" tabIndex={tab === t.id ? 0 : -1} onClick={() => setParams({ tab: t.id }, { replace: true })} className={cn("h-10 rounded-full px-4 text-small font-medium transition-colors", tab === t.id ? "bg-ink text-paper" : "border border-line hover:bg-surface-2")}>
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="lab-panel" aria-labelledby={`lab-tab-${tab}`}>
        {tab === "usage" && <UsageTab />}
        {tab === "compare" && <Compare />}
        {tab === "benchmark" && <Benchmark />}
        {tab === "device" && <DeviceTab />}
      </div>
    </div>
  );
}
