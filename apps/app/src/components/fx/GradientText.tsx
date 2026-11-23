import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * The hybrid gradient as a text fill (teal to indigo). One per app: the Home hero word.
 * It is a static gradient, so it needs no motion branch; the gradient is part of the brand, not an animation.
 */
export function GradientText({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn("text-signal italic", className)}>{children}</span>;
}
