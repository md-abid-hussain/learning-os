import type { AgentStepLite } from "@learning-os/schema";
import { ChevronRight, LoaderCircle } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";
import type { LiveStep } from "../live";

/** One line of the timeline: a small dot on a thin line, the step in `ink-2`. */
function Line({ label, state }: { label: string; state: "running" | "ok" | "failed" }) {
  return (
    <li className="relative flex items-start gap-2.5 pl-0.5">
      {state === "running" ? (
        <LoaderCircle aria-hidden="true" className="mt-[3px] size-3 shrink-0 animate-spin text-ink-2" />
      ) : (
        <span aria-hidden="true" className={cn("mt-[6px] size-1.5 shrink-0 rounded-full", state === "ok" ? "bg-ink-2" : "border border-ink-2")} />
      )}
      <span className="min-w-0">{label}</span>
    </li>
  );
}

/**
 * What the agent did, as a quiet timeline (design §5 Tutor): live while it works; under a saved answer, one line that opens
 * to the full list ("4 steps").
 */
export function StepTrace({ steps, live, className }: { steps?: readonly AgentStepLite[]; live?: readonly LiveStep[]; className?: string }) {
  const [open, setOpen] = useState(false);
  if (live) {
    if (live.length === 0) return null;
    return (
      <ol className={cn("flex flex-col gap-1 text-small text-ink-2", className)} aria-label="Steps" aria-live="polite">
        {live.map((s) => (
          <Line key={s.key} label={s.done?.label ?? s.label} state={s.done ? (s.done.outcome === "ok" ? "ok" : "failed") : "running"} />
        ))}
      </ol>
    );
  }
  if (!steps || steps.length === 0) return null;
  if (steps.length === 1) {
    return (
      <ol className={cn("text-small text-ink-2", className)} aria-label="Steps">
        <Line label={steps[0]!.label} state={steps[0]!.outcome === "ok" ? "ok" : "failed"} />
      </ol>
    );
  }
  return (
    <div className={cn("text-small text-ink-2", className)}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="-mx-1 inline-flex h-6 items-center gap-1 rounded-[6px] px-1 hover:text-ink">
        <ChevronRight aria-hidden="true" className={cn("size-3.5", open && "rotate-90")} />
        {steps.length} steps
      </button>
      {open && (
        <ol className="mt-1 flex flex-col gap-1" aria-label="Steps">
          {steps.map((s, i) => (
            <Line key={i} label={s.label} state={s.outcome === "ok" ? "ok" : "failed"} />
          ))}
        </ol>
      )}
    </div>
  );
}
