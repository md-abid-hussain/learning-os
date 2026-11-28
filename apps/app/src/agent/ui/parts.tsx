import { Cloud, Laptop } from "lucide-react";
import { SheetDescription, SheetTitle } from "@/components/ui/sheet";
import type { ComponentProps, ReactNode } from "react";
import { Chip } from "@/components/ui/chip";
import { cn } from "@/lib/utils";
import { GENERAL_TAG } from "../general";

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
const TONE = { ready: "success", building: "cloud", stopped: "warn", queued: "neutral", none: "outline" } as const;

/** Status pill: the foundation's `Chip` with the design's status names (Ready, Building, Stopped, Queued, Not built). */
export function Pill({ tone, children, className }: { tone: PillTone; children: ReactNode; className?: string }) {
  return (
    <Chip tone={TONE[tone]} className={cn("shrink-0", className)}>
      {children}
    </Chip>
  );
}

/** Where an answer ran and how long it took: "Cloud, 3.8 s". Teal is this device, indigo the cloud. */
export function RouteTag({ target, ms, className }: { target: "device" | "cloud"; ms?: number; className?: string }) {
  const Icon = target === "device" ? Laptop : Cloud;
  const time = ms ? `, ${ms < 10_000 ? (ms / 1000).toFixed(1) : Math.round(ms / 1000)} s` : "";
  return (
    <span className={cn("inline-flex h-[22px] shrink-0 items-center gap-1 whitespace-nowrap rounded-[6px] px-2 text-caption font-medium", target === "device" ? "bg-device-soft text-device" : "bg-cloud-soft text-cloud", className)}>
      <Icon aria-hidden="true" className="size-3.5" />
      {target === "device" ? "On device" : "Cloud"}
      {time}
    </span>
  );
}

/** The tag on an answer from general knowledge, in place of a sentence saying so in the answer (MD-511). */
export function OffMaterialTag({ className }: { className?: string }) {
  return (
    <Chip tone="outline" className={cn("shrink-0", className)} title="Nothing in your material covered this, so it was answered from general knowledge.">
      {GENERAL_TAG}
    </Chip>
  );
}

/** The foundation's segmented control (design §4). */
export { Segmented } from "@/components/ui/segmented";

/** A 32 px icon button with a label for screen readers (the shared Button is restyled by the foundation; this one matches §4 now). */
export function IconButton({ label, className, children, ...props }: ComponentProps<"button"> & { label: string }) {
  return (
    <button type="button" aria-label={label} title={label} className={cn("grid size-8 shrink-0 place-items-center rounded-[8px] text-ink-2 hover:bg-surface-2 hover:text-ink disabled:opacity-50", className)} {...props}>
      {children}
    </button>
  );
}

/** A footer action as quiet text (Copy, Draw this, Quiz me on this), 12 px `ink-2`. */
export function SmallButton({ className, ...props }: ComponentProps<"button">) {
  return <button type="button" className={cn("inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-[4px] text-caption text-ink-2 hover:text-ink disabled:opacity-50 [&_svg]:size-3", className)} {...props} />;
}

/** A sheet's header: the title and one line under it. The shared sheet supplies the frame and the close button. */
export function SheetHead({ title, description }: { title: string; description: ReactNode }) {
  return (
    <div className="flex shrink-0 flex-col gap-1 pr-8">
      <SheetTitle className="text-h3">{title}</SheetTitle>
      <SheetDescription className="text-small text-ink-2">{description}</SheetDescription>
    </div>
  );
}
