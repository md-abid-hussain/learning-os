import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export const chipVariants = cva("inline-flex h-[22px] items-center gap-1.5 whitespace-nowrap rounded-[6px] px-2 text-caption font-medium", {
  variants: {
    tone: {
      neutral: "bg-surface-2 text-ink-2",
      device: "bg-device-soft text-device",
      cloud: "bg-cloud-soft text-cloud",
      offline: "bg-offline-soft text-offline",
      outline: "border border-line bg-surface text-ink-2",
      success: "bg-success-soft text-success",
      warn: "bg-warn-soft text-warn",
    },
  },
  defaultVariants: { tone: "neutral" },
});

/** Status pill (design-approved.md §4): Ready is success, Building is cloud, Stopped is warn, Queued is neutral, Not built is outline. `device` and `cloud` carry the routing colours; pair them with an icon or label, never colour alone. */
export function Chip({ className, tone, ...props }: ComponentProps<"span"> & VariantProps<typeof chipVariants>) {
  return <span className={cn(chipVariants({ tone }), className)} {...props} />;
}
