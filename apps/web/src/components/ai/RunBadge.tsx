import { useId } from "react";
import { Cloud, Clock, Cpu } from "lucide-react";
import type { Trace } from "@learning-os/kernel";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { RUN_LABEL, SWITCHED_LABEL, SWITCHED_TOOLTIP, type RunTargetKind } from "./labels";
import { useTraceDrawer } from "./TraceDrawer";

export interface RunBadgeProps {
  /** Where the result ran. `none` renders nothing, so a caller can pass a result's state straight through. */
  target: RunTargetKind;
  /** In the accessible name and tooltip: "offline", "needs a cloud feature", "too long for this device". */
  reason?: string;
  /** The result moved from the device to the cloud: the label becomes "Switched to cloud". */
  fellBack?: boolean;
  size?: "sm" | "md";
  /** The Kernel trace behind the result. The TraceDrawer reads its timings, model and mode. */
  trace?: Trace | null;
  className?: string;
}

const ICON = { device: Cpu, cloud: Cloud, queued: Clock } as const;
const VARIANT = { device: "device", cloud: "cloud", queued: "queued" } as const;

/**
 * Says where an AI result ran, and opens the TraceDrawer. It is only ever put on a result (finished or
 * queued). A control that will start AI work carries a RunHint instead.
 */
export function RunBadge({ target, reason, fellBack = false, size = "sm", trace = null, className }: RunBadgeProps) {
  const id = useId();
  const drawer = useTraceDrawer();
  if (target === "none") return null;

  const shown = fellBack ? "cloud" : target;
  const Icon = ICON[shown];
  const label = fellBack ? SWITCHED_LABEL : RUN_LABEL[target];
  const tooltip = fellBack ? SWITCHED_TOOLTIP : reason ? reason.charAt(0).toUpperCase() + reason.slice(1) : null;
  const expanded = drawer.openFor === id;

  const badge = (
    <Badge
      asChild
      variant={VARIANT[shown]}
      className={cn(
        "relative cursor-pointer gap-1.5 overflow-visible px-2.5 text-caption",
        size === "sm" ? "h-6" : "h-7",
        // A 44 px hit area under a coarse pointer, with the small visual unchanged.
        "pointer-coarse:before:absolute pointer-coarse:before:-inset-2.5",
        className,
      )}
    >
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={expanded}
        aria-label={reason && !fellBack ? `${label}, ${reason}` : label}
        onClick={() => drawer.open({ id, target, reason, fellBack, trace })}
      >
        <Icon aria-hidden className="size-3.5" strokeWidth={1.75} />
        {label}
      </button>
    </Badge>
  );

  if (!tooltip) return badge;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{badge}</TooltipTrigger>
      <TooltipContent>{tooltip}</TooltipContent>
    </Tooltip>
  );
}

/**
 * The label shown before an action runs: a glyph and words in muted text, never a button.
 * RunBadge is for results; RunHint is the pattern beside a control that will start AI work.
 */
export function RunHint({ target, className }: { target: "device" | "cloud"; className?: string }) {
  const Icon = target === "device" ? Cpu : Cloud;
  return (
    <span className={cn("inline-flex items-center gap-1 text-caption text-muted-foreground", className)}>
      <Icon aria-hidden className="size-3.5" strokeWidth={1.75} />
      {target === "device" ? "Runs on this device" : "Uses the cloud"}
    </span>
  );
}
