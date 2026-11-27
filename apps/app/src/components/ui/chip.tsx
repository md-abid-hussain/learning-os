import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export const chipVariants = cva("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-caption font-medium leading-5", {
  variants: {
    tone: {
      neutral: "bg-surface-2 text-ink",
      device: "bg-device-soft text-device",
      cloud: "bg-cloud-soft text-cloud",
      offline: "bg-offline-soft text-offline",
      outline: "border border-line bg-surface text-ink",
    },
  },
  defaultVariants: { tone: "neutral" },
});

/** Small pill. `device` and `cloud` carry the routing colours; pair them with an icon or label, never colour alone. */
export function Chip({ className, tone, ...props }: ComponentProps<"span"> & VariantProps<typeof chipVariants>) {
  return <span className={cn(chipVariants({ tone }), className)} {...props} />;
}
