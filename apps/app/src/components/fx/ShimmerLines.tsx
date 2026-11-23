import { useMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";

interface ShimmerLinesProps {
  lines?: number;
  className?: string;
}

/** The thinking state: placeholder lines, not a spinner. Full: a shimmer sweeps across. Otherwise: still grey lines. */
export function ShimmerLines({ lines = 3, className }: ShimmerLinesProps) {
  const { full } = useMotion();
  const widths = ["100%", "92%", "64%", "80%", "48%"];
  return (
    <div className={cn("flex flex-col gap-2.5", className)} role="status" aria-label="Thinking">
      {Array.from({ length: lines }, (_, i) => (
        <div
          key={i}
          aria-hidden="true"
          className={cn("h-3.5 rounded-full bg-surface-2", full && "shimmer")}
          style={{ width: widths[i % widths.length] }}
        />
      ))}
    </div>
  );
}
