import { useEffect, useState } from "react";
import { AnimatePresence, m } from "motion/react";
import { dur, ease, useMotion } from "@/lib/motion";

interface RotatingTextProps {
  /** Phrases to rotate through. The first one is the static fallback. */
  items: readonly string[];
  className?: string;
  intervalMs?: number;
}

/**
 * Rotating example text for the omnibar placeholder ("Paste your syllabus…"). Full motion: slides between phrases.
 * Reduced and off: the first phrase, still. Hidden from assistive technology; the input carries its own label.
 */
export function RotatingText({ items, className, intervalMs = 3600 }: RotatingTextProps) {
  const { full } = useMotion();
  const [i, setI] = useState(0);

  useEffect(() => {
    if (!full || items.length < 2) return;
    const id = setInterval(() => setI((n) => (n + 1) % items.length), intervalMs);
    return () => clearInterval(id);
  }, [full, items.length, intervalMs]);

  if (!full) return <span className={className} aria-hidden="true">{items[0]}</span>;
  return (
    <span className={className} aria-hidden="true" style={{ display: "inline-block", position: "relative" }}>
      <AnimatePresence mode="wait" initial={false}>
        <m.span
          key={i}
          style={{ display: "inline-block" }}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: dur.base, ease }}
        >
          {items[i]}
        </m.span>
      </AnimatePresence>
    </span>
  );
}
