import type { ReactNode } from "react";
import { m } from "motion/react";
import { dur, ease, useMotion } from "@/lib/motion";

interface InViewProps {
  children: ReactNode;
  className?: string;
  /** Position in a staggered group: delay is index × 70 ms (full motion only). */
  index?: number;
  y?: number;
}

/**
 * Scroll reveal for long pages (the welcome page). Rises and fades in once when it enters the viewport. Reduced: a short
 * fade, no travel. Off: renders at once.
 */
export function InView({ children, className, index = 0, y = 22 }: InViewProps) {
  const { full, fades } = useMotion();
  if (!fades) return <div className={className}>{children}</div>;
  return (
    <m.div
      className={className}
      initial={{ opacity: 0, y: full ? y : 0 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "0px 0px -8% 0px" }}
      transition={{ duration: full ? dur.hero : dur.fast, delay: full ? index * 0.07 : 0, ease }}
    >
      {children}
    </m.div>
  );
}
