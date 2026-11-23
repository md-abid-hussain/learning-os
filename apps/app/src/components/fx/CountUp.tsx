import { useEffect, useRef, useState } from "react";
import { animate } from "motion/react";
import { useMotion } from "@/lib/motion";

interface CountUpProps {
  value: number;
  className?: string;
  format?: (n: number) => string;
}

/** Number ticker for mastery, allowance and countdowns. Full: counts to the value. Otherwise: the final value at once. */
export function CountUp({ value, className, format = (n) => String(Math.round(n)) }: CountUpProps) {
  const { full } = useMotion();
  const from = useRef(value);
  const [shown, setShown] = useState(value);

  useEffect(() => {
    if (!full) {
      from.current = value;
      setShown(value);
      return;
    }
    const controls = animate(from.current, value, {
      duration: 0.6,
      ease: [0.2, 0.8, 0.2, 1],
      onUpdate: (n) => setShown(n),
      onComplete: () => {
        from.current = value;
      },
    });
    return () => controls.stop();
  }, [value, full]);

  return (
    <span className={className} aria-label={format(value)}>
      <span aria-hidden="true">{format(shown)}</span>
    </span>
  );
}
