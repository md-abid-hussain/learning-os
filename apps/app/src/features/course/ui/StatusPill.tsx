import { Chip } from "@/components/ui/chip";
import type { UnitView } from "../lib/unitState";

/**
 * A unit's status as a pill (approved design §4, the foundation's `Chip`): Ready, Building N of M, Stopped N of M, Queued,
 * Not built. It never wraps; the words carry the meaning, the colour only repeats it.
 */
export function pillFor(view: Pick<UnitView, "phase" | "ready" | "total">): { label: string; tone: "success" | "cloud" | "warn" | "neutral" | "outline" } {
  const count = view.total !== undefined ? ` ${view.ready} of ${view.total}` : "";
  switch (view.phase) {
    case "ready":
      return { label: "Ready", tone: "success" };
    case "building":
      return { label: `Building${count}`, tone: "cloud" };
    case "waiting":
      return { label: "Queued", tone: "neutral" };
    case "paused":
      return { label: `Paused${count}`, tone: "neutral" };
    case "stopped":
      return { label: `Stopped${count}`, tone: "warn" };
    case "failed":
      return { label: "Didn't finish", tone: "warn" };
    default:
      return { label: "Not built", tone: "outline" };
  }
}

export function StatusPill({ view, className }: { view: Pick<UnitView, "phase" | "ready" | "total">; className?: string }) {
  const { label, tone } = pillFor(view);
  return (
    <Chip tone={tone} className={className}>
      {label}
    </Chip>
  );
}

/** A 110 px mastery bar (a 4 px track) with its percentage: how much of a unit is secure. */
export function MasteryBar({ value, label }: { value: number; label: string }) {
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100);
  return (
    <span role="meter" aria-label={label} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className="flex w-[110px] shrink-0 items-center gap-2 text-caption text-ink-2">
      <span className="h-1 flex-1 rounded-[2px] bg-surface-2">
        <span className="block h-1 rounded-[2px] bg-ink" style={{ width: `${pct}%` }} />
      </span>
      <span className="w-[30px] text-right tabular-nums">{pct}%</span>
    </span>
  );
}
