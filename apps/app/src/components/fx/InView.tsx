import type { ReactNode } from "react";

interface InViewProps {
  children: ReactNode;
  className?: string;
  /** Kept for existing callers; nothing staggers any more. */
  index?: number;
  /** Kept for existing callers; nothing travels any more. */
  y?: number;
}

/**
 * Was a scroll reveal (rise and fade as each block entered the viewport). Nov 28 redesign §12: a slide-up on every section
 * reads as generated, so the content is simply there. The wrapper stays so the welcome page's layout is unchanged.
 */
export function InView({ children, className }: InViewProps) {
  return <div className={className}>{children}</div>;
}
