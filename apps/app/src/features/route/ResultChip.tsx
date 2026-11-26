import type { Trace } from "@learning-os/kernel";
import { Cloud, Cpu } from "lucide-react";
import { Chip } from "@/components/ui/chip";
import { projectOfTrace } from "@/kernel/routeProject";
import { formatMs, reasonSentence } from "./model";

/** The privacy / source word on a result: what a learner wants to know about where their words went. */
export function resultNote(trace: Pick<Trace, "target" | "needs" | "fellBack">): string {
  if (trace.target === "device") return "private";
  if (trace.needs?.some((n) => n === "grounding" || n === "tools.search" || n === "url-context")) return "web sources";
  return trace.fellBack ? "moved from device" : "";
}

/**
 * The chip beside every AI result: route, time, privacy ("Device · 1.2 s · private"). Used by every screen that shows an
 * answer, so a judge learns where each answer ran without opening anything. Hover or focus reveals the reason.
 */
export function ResultChip({ trace, className }: { trace: Trace; className?: string }) {
  const device = trace.target === "device";
  const time = formatMs(trace.firstChunkMs ?? trace.latencyMs);
  return (
    <Chip tone={device ? "device" : "cloud"} className={className} title={reasonSentence(trace)}>
      {device ? <Cpu aria-hidden="true" className="size-3.5" /> : <Cloud aria-hidden="true" className="size-3.5" />}
      <span>{device ? "Device" : "Cloud"}</span>
      <span className="font-mono font-normal">{time}</span>
      {resultNote(trace) && <span className="font-normal">{resultNote(trace)}</span>}
      {import.meta.env.DEV && projectOfTrace(trace) && <span className="font-mono font-normal">credits</span>}
    </Chip>
  );
}
