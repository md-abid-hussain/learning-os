import type { ReactNode } from "react";
import { m } from "motion/react";
import { ease, dur, useMotion } from "@/lib/motion";

interface RevealProps {
  children: ReactNode;
  className?: string;
  /** Position in a staggered group: delay is index × 50 ms. */
  index?: number;
  /** Travel distance in px (full motion only). */
  y?: number;
  as?: "div" | "section" | "li" | "ul" | "header";
  "aria-label"?: string;
}

/**
 * Entrance reveal. Full: rises and fades in. Reduced: a short fade, no travel. Off: renders at once.
 * Use it for first-load reveals and staggered lists; screens never check reduced motion themselves.
 */
export function Reveal({ children, className, index = 0, y = 14, as = "div", "aria-label": ariaLabel }: RevealProps) {
  const { full, fades } = useMotion();
  const Tag = m[as];
  if (!fades) return <Tag className={className} aria-label={ariaLabel}>{children}</Tag>;
  return (
    <Tag
      className={className}
      aria-label={ariaLabel}
      initial={{ opacity: 0, y: full ? y : 0 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: full ? dur.hero * 0.7 : dur.fast, delay: full ? index * 0.05 : 0, ease }}
    >
      {children}
    </Tag>
  );
}
