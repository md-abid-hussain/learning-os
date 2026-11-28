import type { AgentStepLite } from "@learning-os/schema";
import { Check, ChevronDown, Cpu, Globe, Library, LoaderCircle, X } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import type { LiveStep } from "../live";

const iconFor = (tool: string) => (tool === "web_search" || tool === "read_url" ? Globe : tool === "device" ? Cpu : Library);

/** What the agent did, live while it works and collapsed under a finished answer ("3 steps"). */
export function StepTrace({ steps, live, latencyMs, className }: { steps?: readonly AgentStepLite[]; live?: readonly LiveStep[]; latencyMs?: number; className?: string }) {
  const [open, setOpen] = useState(false);
  if (live) {
    if (live.length === 0) return null;
    return (
      <ol className={cn("flex flex-col gap-1 text-small text-ink-2", className)} aria-label="Steps" aria-live="polite">
        {live.map((s) => {
          const Icon = s.done ? (s.done.outcome === "ok" ? Check : X) : LoaderCircle;
          return (
            <li key={s.key} className="flex items-start gap-2">
              <Icon aria-hidden="true" className={cn("mt-0.5 size-3.5 shrink-0", !s.done && "animate-spin", s.done?.outcome === "ok" && "text-device")} />
              <span className="min-w-0">{s.done?.label ?? s.label}</span>
            </li>
          );
        })}
      </ol>
    );
  }
  if (!steps || steps.length === 0) return null;
  const seconds = latencyMs ? `${Math.max(1, Math.round(latencyMs / 1000))} s` : "";
  const web = steps.some((s) => s.tool === "web_search" || s.tool === "read_url");
  const SummaryIcon = steps.every((s) => s.tool === "device") ? Cpu : web ? Globe : Library;
  return (
    <div className={cn("text-small text-ink-2", className)}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="inline-flex h-8 items-center gap-1.5 rounded-full px-2 -mx-2 hover:bg-surface-2 hover:text-ink pointer-coarse:h-11">
        <SummaryIcon aria-hidden="true" className="size-3.5" />
        {steps.length === 1 ? steps[0]!.label : `${steps.length} steps`}
        {seconds && <span className="ml-1 tabular-nums">{seconds}</span>}
        {steps.length > 1 && <ChevronDown aria-hidden="true" className={cn("size-3.5 transition-transform", open && "rotate-180")} />}
      </button>
      {open && steps.length > 1 && (
        <ol className="mt-1 flex flex-col gap-1 border-l border-line pl-3">
          {steps.map((s, i) => {
            const Icon = iconFor(s.tool);
            return (
              <li key={i} className={cn("flex items-start gap-2", s.outcome !== "ok" && "opacity-60")}>
                <Icon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                <span className="min-w-0">{s.label}</span>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
