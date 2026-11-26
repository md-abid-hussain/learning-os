import { m } from "motion/react";
import { useMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";

interface StreamTextProps {
  /** The text so far. Pass the growing string; words already shown do not animate again. */
  text: string;
  className?: string;
}

/**
 * Streamed answer text. Full: each new word blurs in softly. Otherwise: instant append.
 * Do not put it in an `aria-live` region: a screen reader would read every word as it lands. Announce the start and the end
 * once with `useAnnounceStream` from `@/kernel/live` instead.
 */
export function StreamText({ text, className }: StreamTextProps) {
  const { full } = useMotion();
  if (!full) return <span className={className}>{text}</span>;
  const parts = text.split(/(\s+)/);
  return (
    <span className={cn(className)}>
      {parts.map((part, i) =>
        /^\s+$/.test(part) || part === "" ? (
          part
        ) : (
          <m.span
            key={i}
            style={{ display: "inline-block" }}
            initial={{ opacity: 0, filter: "blur(4px)" }}
            animate={{ opacity: 1, filter: "blur(0px)" }}
            transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}
          >
            {part}
          </m.span>
        ),
      )}
    </span>
  );
}
