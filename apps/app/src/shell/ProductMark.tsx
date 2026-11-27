import { cn } from "@/lib/utils";

/**
 * The mark: an "L" on an ink tile, with a highlighter stroke laid under its foot. Studying is reading with a marker in hand;
 * the stroke is the product's one bold colour (Nov 28 redesign §12). It reads the same in light and dark because the tile is
 * ink in both.
 */
export function ProductMark({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 32 32" className={cn("block size-7 shrink-0 rounded-[8px] dark:ring-1 dark:ring-line", className)}>
      <rect width="32" height="32" rx="8" fill="#161A2B" />
      <path d="M8.5 18.6 L25 17.4 L25.4 24.2 L8.8 25.2 Z" fill="#FFE45C" />
      <path d="M12 7.5 V21.5 H22" fill="none" stroke="#FFFFFF" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** The name, set in the interface face: "Learning" in ink, "OS" a step quieter. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-baseline gap-1 text-[17px] font-semibold leading-none tracking-[-0.02em]", className)}>
      <span>Learning</span>
      <span className="text-ink-2 max-[379px]:hidden">OS</span>
    </span>
  );
}
