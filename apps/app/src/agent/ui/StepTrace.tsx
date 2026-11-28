import type { AgentStepLite } from "@learning-os/schema";
import { ArrowUpRight, ChartLine, Cpu, FileText, Globe, LibraryBig, LoaderCircle, PenLine, Search, X, type LucideIcon } from "lucide-react";
import { Fragment, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { LiveStep } from "../live";

const ICONS: Record<string, LucideIcon> = {
  list_library: LibraryBig,
  search_library: Search,
  read_source: FileText,
  read_unit: FileText,
  learner_state: ChartLine,
  web_search: Globe,
  read_url: Globe,
  open: ArrowUpRight,
  device: Cpu,
};
const iconFor = (tool?: string): LucideIcon => (tool && ICONS[tool]) || (tool?.startsWith("propose_") ? PenLine : Search);

/** "Searched your library for “x”: 6 passages" as "Searched your library for x, 6 passages", the searched words in `ink`. */
function Label({ text }: { text: string }) {
  const parts = text.replace(/: /, ", ").split(/“([^”]*)”/);
  return (
    <>
      {parts.map((p, i) =>
        i % 2 === 1 ? (
          <span key={i} className="font-medium text-ink">
            {p}
          </span>
        ) : (
          <Fragment key={i}>{p}</Fragment>
        ),
      )}
    </>
  );
}

function Step({ tool, label, state, last }: { tool?: string; label: string; state: "running" | "ok" | "failed"; last: boolean }): ReactNode {
  const Icon = state === "running" ? LoaderCircle : state === "failed" ? X : iconFor(tool);
  return (
    <li className="flex items-start gap-2.5">
      <span aria-hidden="true" className="flex w-[18px] shrink-0 flex-col items-center">
        <Icon className={cn("mt-0.5 size-[15px] text-ink-2", state === "running" && "animate-spin")} strokeWidth={1.75} />
        {!last && <span className="mt-[3px] h-3 w-px bg-line" />}
      </span>
      <span className="min-w-0 pb-2 text-small text-ink-2">
        <Label text={label} />
      </span>
    </li>
  );
}

/** What the agent did, as a quiet timeline (design §5 Tutor): an icon per kind of step on a thin line, live while it works. */
export function StepTrace({ steps, live, className }: { steps?: readonly AgentStepLite[]; live?: readonly LiveStep[]; className?: string }) {
  const items = live
    ? live.map((s) => ({ key: s.key, tool: s.done?.tool, label: s.done?.label ?? s.label, state: s.done ? (s.done.outcome === "ok" ? "ok" : "failed") : "running" }) as const)
    : (steps ?? []).map((s, i) => ({ key: String(i), tool: s.tool, label: s.label, state: s.outcome === "ok" ? "ok" : "failed" }) as const);
  if (items.length === 0) return null;
  return (
    <ol className={cn("flex flex-col", className)} aria-label="What the agent did" {...(live ? { "aria-live": "polite" as const } : {})}>
      {items.map((s, i) => (
        <Step key={s.key} tool={s.tool} label={s.label} state={s.state} last={i === items.length - 1} />
      ))}
    </ol>
  );
}
