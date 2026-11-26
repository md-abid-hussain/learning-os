import { useId } from "react";
import { cn } from "@/lib/utils";

/**
 * The mark: an "L" drawn as a route. A teal node (the device) at the top, an indigo node (the cloud) at the foot, and the
 * path between them in the hybrid gradient, on an ink tile. It is the product's one idea (work moves between the two) and
 * the first letter of the name, and it reads the same in light and dark because the tile is ink in both.
 */
export function ProductMark({ className }: { className?: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg aria-hidden="true" viewBox="0 0 32 32" className={cn("block size-[30px] shrink-0", className)}>
      <defs>
        <linearGradient id={`g${id}`} x1="10" y1="8" x2="23" y2="24" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#2DD4BF" />
          <stop offset="1" stopColor="#818CF8" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill="#0E1116" />
      <path d="M10.5 8.5V19.5c0 2.5 1.8 4.5 4.5 4.5h6.5" fill="none" stroke={`url(#g${id})`} strokeWidth="3" strokeLinecap="round" />
      <circle cx="10.5" cy="8.5" r="3.2" fill="#2DD4BF" />
      <circle cx="22" cy="24" r="3.2" fill="#818CF8" />
    </svg>
  );
}

/** The name: "Learning" in the display serif, "OS" as a small mono tag. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-baseline gap-1.5 leading-none", className)}>
      <span className="font-serif text-[24px] tracking-[-0.01em]">Learning</span>{" "}
      <span className="font-mono text-[11px] font-medium tracking-[0.14em] text-ink-2 max-[379px]:hidden">OS</span>
    </span>
  );
}
