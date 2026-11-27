import type { ReactNode } from "react";
import { m } from "motion/react";
import { dur, ease, useMotion } from "@/lib/motion";

interface RevealProps {
  children: ReactNode;
  className?: string;
  /** Kept for existing callers; the reveal no longer staggers (Nov 28 redesign §12). */
  index?: number;
  /** Kept for existing callers; the reveal no longer travels. */
  y?: number;
  as?: "div" | "section" | "li" | "ul" | "header";
  "aria-label"?: string;
}

/**
 * Entrance: a short fade, the same for every section, with no rise and no stagger. A slide-up on every block reads as
 * generated; the page should simply be there. Off: renders at once.
 */
export function Reveal({ children, className, as = "div", "aria-label": ariaLabel }: RevealProps) {
  const { fades } = useMotion();
  const Tag = m[as];
  if (!fades) return <Tag className={className} aria-label={ariaLabel}>{children}</Tag>;
  return (
    <Tag className={className} aria-label={ariaLabel} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: dur.base, ease }}>
      {children}
    </Tag>
  );
}
