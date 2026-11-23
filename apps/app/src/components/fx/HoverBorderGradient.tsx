import type { ComponentProps } from "react";
import { HoverBorderGradient as Vendor } from "./vendor/hover-border-gradient";
import { useMotion } from "@/lib/motion";

/** Primary call to action with an orbiting border highlight (Aceternity Hover Border Gradient). Off or reduced: a plain ink button. */
export function HoverBorderGradient({ children, className, ...props }: ComponentProps<"button">) {
  const { full } = useMotion();
  if (!full) {
    return (
      <button type="button" className={`inline-flex h-11 items-center gap-2 rounded-control bg-ink px-[18px] font-medium text-paper ${className ?? ""}`} {...props}>
        {children}
      </button>
    );
  }
  return (
    <Vendor as="button" className={className} {...(props as object)}>
      {children}
    </Vendor>
  );
}
