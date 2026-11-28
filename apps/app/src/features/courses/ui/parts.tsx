import { useId, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { Pill } from "../lib/model";

/**
 * Small controls of the approved design (design-approved.md §4) for the Courses and New course screens. They use the
 * token names only, so they follow the foundation's values.
 */

const PILL: Record<Pill["tone"], string> = {
  ready: "bg-success/10 text-success",
  building: "bg-cloud-soft text-cloud",
  stopped: "bg-warn/10 text-warn",
  queued: "bg-surface-2 text-ink-2",
  "not-built": "border border-line text-ink-2",
};

export function StatusPill({ pill, className }: { pill: Pill; className?: string }) {
  return <span className={cn("inline-flex h-[22px] shrink-0 items-center whitespace-nowrap rounded-[6px] px-2 text-caption font-medium", PILL[pill.tone], className)}>{pill.label}</span>;
}

/** A 24 px ring: how much of something is done (0 to 1). The number is in the label for screen readers. */
export function ProgressRing({ value, label, size = 24 }: { value: number; label: string; size?: number }) {
  const r = (size - 4) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.min(1, Math.max(0, value));
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} className="shrink-0 -rotate-90">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={3} className="stroke-surface-2" />
      {v > 0 && <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={3} strokeLinecap="round" strokeDasharray={`${v * c} ${c}`} className={v >= 1 ? "stroke-success" : "stroke-ink"} />}
    </svg>
  );
}

/** A segmented control: a track with one selected segment. Arrow keys move between segments (radio group). */
export function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex max-w-full flex-wrap rounded-[8px] bg-surface-2 p-[2px]">
      {options.map((o, i) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on || (i === 0 && !options.some((x) => x.value === value)) ? 0 : -1}
            onClick={() => onChange(o.value)}
            onKeyDown={(e) => {
              const d = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
              if (!d) return;
              e.preventDefault();
              const next = options[(i + d + options.length) % options.length]!;
              onChange(next.value);
              (e.currentTarget.parentElement?.children[(i + d + options.length) % options.length] as HTMLElement | undefined)?.focus();
            }}
            className={cn("h-7 whitespace-nowrap rounded-[6px] px-2.5 text-small font-medium", on ? "bg-surface text-ink shadow-[0_1px_2px_rgb(16_17_20/0.08)]" : "text-ink-2 hover:text-ink")}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** An on/off switch. */
export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)} className={cn("relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors", checked ? "bg-ink" : "bg-line")}>
      <span className={cn("inline-block size-4 rounded-full bg-surface shadow-[0_1px_2px_rgb(16_17_20/0.2)] transition-transform", checked ? "translate-x-[18px]" : "translate-x-[2px]")} />
    </button>
  );
}

/** A section heading, 10 px above its panel. */
export function SectionHeading({ children, action, id }: { children: ReactNode; action?: ReactNode; id?: string }) {
  return (
    <div className="mb-2.5 flex flex-wrap items-center gap-3">
      <h2 id={id} className="text-h3 font-semibold">
        {children}
      </h2>
      {action ? <div className="ml-auto">{action}</div> : null}
    </div>
  );
}

/** A row of a settings panel: the label (and a line under it) on the left, the control on the right; wraps when narrow. */
export function SettingRow({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  const id = useId();
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3" role="group" aria-labelledby={id}>
      <div className="min-w-[200px] flex-1">
        <div id={id} className="text-body font-medium">
          {label}
        </div>
        {hint ? <div className="text-caption text-ink-2">{hint}</div> : null}
      </div>
      <div className="ml-auto">{children}</div>
    </div>
  );
}

/** Button classes of the approved design: 32 px (28 small), 8 px radius, 13 px medium. */
export const btn = {
  primary: "inline-flex h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] bg-ink px-3 text-small font-medium text-surface hover:opacity-90 disabled:pointer-events-none disabled:opacity-50",
  secondary: "inline-flex h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] border border-line bg-surface px-3 text-small font-medium text-ink hover:bg-surface-2 disabled:pointer-events-none disabled:opacity-50",
  ghost: "inline-flex h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] px-2.5 text-small font-medium text-ink-2 hover:bg-surface-2 hover:text-ink disabled:pointer-events-none disabled:opacity-50",
  small: "h-7 px-2.5 text-caption",
  icon: "inline-flex size-8 shrink-0 items-center justify-center rounded-[8px] text-ink-2 hover:bg-surface-2 hover:text-ink disabled:opacity-30",
} as const;
