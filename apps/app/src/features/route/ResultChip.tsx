import type { Trace } from "@learning-os/kernel";
import { Cloud, Laptop } from "lucide-react";
import { Chip } from "@/components/ui/chip";
import { formatMs, reasonSentence } from "./model";

/** The privacy / source word on a result: what a learner wants to know about where their words went. */
export function resultNote(trace: Pick<Trace, "target" | "needs" | "fellBack">): string {
  if (trace.target === "device") return "private";
  if (trace.needs?.some((n) => n === "grounding" || n === "tools.search" || n === "url-context")) return "web sources";
  return trace.fellBack ? "moved from device" : "";
}

/**
 * The chip beside every AI result: route, time, privacy ("On device, 1.2 s, private"), with the same icon and words as the
 * route pill in the top bar, and commas, never middle dots (design-approved.md §2). No internal names
 * (Firebase project, model tier): the hover text gives the reason. Used by every screen that shows an
 * answer, so a judge learns where each answer ran without opening anything. Hover or focus reveals the reason.
 */
export function ResultChip({ trace, className }: { trace: Trace; className?: string }) {
  const device = trace.target === "device";
  const time = formatMs(trace.firstChunkMs ?? trace.latencyMs);
  const note = resultNote(trace);
  return (
    <Chip tone={device ? "device" : "cloud"} className={className} title={reasonSentence(trace)}>
      {device ? <Laptop aria-hidden="true" className="size-3.5" /> : <Cloud aria-hidden="true" className="size-3.5" />}
      <span>{device ? "On device" : "Cloud"}</span>
      <span className="-ml-1.5 font-normal tabular-nums">, {time}</span>
      {note && <span className="-ml-1.5 font-normal">, {note}</span>}
    </Chip>
  );
}
