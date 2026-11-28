import { cn } from "@/lib/utils";
import type { UnitView } from "../lib/unitState";

/**
 * A unit's status as a 22 px pill (approved design §4): Ready, Building N of M, Stopped N of M, Queued, Not built. It never
 * wraps; the words carry the meaning, the colour only repeats it.
 */
export function pillFor(view: Pick<UnitView, "phase" | "ready" | "total">): { label: string; tone: "success" | "cloud" | "warn" | "muted" | "outline" } {
  const count = view.total !== undefined ? ` ${view.ready} of ${view.total}` : "";
  switch (view.phase) {
    case "ready":
      return { label: "Ready", tone: "success" };
    case "building":
      return { label: `Building${count}`, tone: "cloud" };
    case "waiting":
      return { label: "Queued", tone: "muted" };
    case "paused":
      return { label: `Paused${count}`, tone: "muted" };
    case "stopped":
      return { label: `Stopped${count}`, tone: "warn" };
    case "failed":
      return { label: "Didn't finish", tone: "warn" };
    default:
      return { label: "Not built", tone: "outline" };
  }
}

const TONES = {
  success: "bg-success-soft text-success",
  cloud: "bg-cloud-soft text-cloud",
  warn: "bg-warn-soft text-warn",
  muted: "bg-surface-2 text-ink-2",
  outline: "border border-line text-ink-2",
} as const;

export function StatusPill({ view, className }: { view: Pick<UnitView, "phase" | "ready" | "total">; className?: string }) {
  const { label, tone } = pillFor(view);
  return <span className={cn("inline-flex h-[22px] shrink-0 items-center whitespace-nowrap rounded-[6px] px-2 text-caption font-medium", TONES[tone], className)}>{label}</span>;
}

/** A 110 px bar with its percentage: how much of a unit is secure. */
export function MasteryBar({ value, label }: { value: number; label: string }) {
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100);
  return (
    <span className="inline-flex shrink-0 items-center gap-2">
      <span role="meter" aria-label={label} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className="h-1.5 w-[110px] rounded-full bg-surface-2">
        <span className="block h-1.5 rounded-full bg-ink" style={{ width: `${pct}%` }} />
      </span>
      <span className="w-9 text-right text-caption tabular-nums text-ink-2">{pct}%</span>
    </span>
  );
}
