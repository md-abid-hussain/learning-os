import type { ReactNode } from "react";

interface RevealProps {
  children: ReactNode;
  className?: string;
  /** Kept for existing callers; nothing animates (design-approved.md §4: no entrance animations). */
  index?: number;
  /** Kept for existing callers. */
  y?: number;
  as?: "div" | "section" | "li" | "ul" | "header";
  "aria-label"?: string;
}

/** Was an entrance animation. The approved design has none: the content is simply there. The wrapper keeps layouts unchanged. */
export function Reveal({ children, className, as = "div", "aria-label": ariaLabel }: RevealProps) {
  const Tag = as;
  return (
    <Tag className={className} aria-label={ariaLabel}>
      {children}
    </Tag>
  );
}
