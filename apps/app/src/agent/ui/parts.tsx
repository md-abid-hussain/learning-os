import { Cloud, Cpu } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Small building blocks of the approved design (docs/redesign/design-approved.md §4) for the agent's screens. They use the
 * shared token names only, so the foundation's new values restyle them.
 */

/** A group of items: one bordered panel, rows divided by lines. */
export function Panel({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("overflow-hidden rounded-[12px] border border-line bg-surface", className)} {...props} />;
}

/** A row of a panel: 52 px or more, title and meta on the left, trailing status and actions wrapping below on narrow widths. */
export function Row({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("flex min-h-[52px] flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-3", className)} {...props} />;
}

/** `text-h3` section heading, 10 px above its panel. */
export function SectionHeading({ children, action, className }: { children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("mb-2.5 flex items-center justify-between gap-3", className)}>
      <h2 className="min-w-0 truncate text-h3">{children}</h2>
      {action}
    </div>
  );
}

export type PillTone = "ready" | "building" | "stopped" | "queued" | "none";
const PILL: Record<PillTone, string> = {
  ready: "bg-success-soft text-success",
  building: "bg-cloud-soft text-cloud",
  stopped: "bg-warn-soft text-warn",
  queued: "bg-surface-2 text-ink-2",
  none: "border border-line text-ink-2",
};

/** Status pill: 22 px, 12 px medium, never wrapping. */
export function Pill({ tone, children, className }: { tone: PillTone; children: ReactNode; className?: string }) {
  return <span className={cn("inline-flex h-[22px] shrink-0 items-center whitespace-nowrap rounded-[6px] px-2 text-caption font-medium", PILL[tone], className)}>{children}</span>;
}

/** Where an answer ran and how long it took: "Cloud, 3.8 s". Teal is this device, indigo the cloud. */
export function RouteTag({ target, ms, className }: { target: "device" | "cloud"; ms?: number; className?: string }) {
  const Icon = target === "device" ? Cpu : Cloud;
  const time = ms ? `, ${ms < 10_000 ? (ms / 1000).toFixed(1) : Math.round(ms / 1000)} s` : "";
  return (
    <span className={cn("inline-flex h-[22px] shrink-0 items-center gap-1 whitespace-nowrap rounded-[6px] px-2 text-caption font-medium", target === "device" ? "bg-device-soft text-device" : "bg-cloud-soft text-cloud", className)}>
      <Icon aria-hidden="true" className="size-3.5" />
      {target === "device" ? "On device" : "Cloud"}
      {time}
    </span>
  );
}

/** Segmented control: a `surface-2` track, the chosen segment on `surface`; 28 px, labels on one line. */
export function Segmented<T extends string>({ value, options, onChange, label, className }: { value: T; options: readonly { value: T; label: string; hint?: string }[]; onChange: (value: T) => void; label: string; className?: string }) {
  return (
    <div role="radiogroup" aria-label={label} className={cn("inline-flex max-w-full shrink-0 overflow-x-auto rounded-[8px] bg-surface-2 p-0.5", className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          title={o.hint}
          onClick={() => onChange(o.value)}
          className={cn("h-7 whitespace-nowrap rounded-[6px] px-3 text-small font-medium transition-colors", value === o.value ? "bg-surface text-ink shadow-[0_1px_2px_rgb(16_17_20/0.08)]" : "text-ink-2 hover:text-ink")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A 32 px icon button with a label for screen readers (the shared Button is restyled by the foundation; this one matches §4 now). */
export function IconButton({ label, className, children, ...props }: ComponentProps<"button"> & { label: string }) {
  return (
    <button type="button" aria-label={label} title={label} className={cn("grid size-8 shrink-0 place-items-center rounded-[8px] text-ink-2 hover:bg-surface-2 hover:text-ink disabled:opacity-50", className)} {...props}>
      {children}
    </button>
  );
}

/** Small text buttons in a footer (Copy, Draw this): 28 px, 12 px. */
export function SmallButton({ className, ...props }: ComponentProps<"button">) {
  return <button type="button" className={cn("inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[8px] px-2 text-caption font-medium text-ink-2 hover:bg-surface-2 hover:text-ink disabled:opacity-50 [&_svg]:size-3.5", className)} {...props} />;
}
