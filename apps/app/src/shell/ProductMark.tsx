import { cn } from "@/lib/utils";

/**
 * The app mark, option A of the approved design (design-approved.md §3): an open book on an ink tile with a teal bookmark,
 * the one touch of colour (this device, where the studying lives). In dark mode a faint outline keeps the tile visible.
 */
export function ProductMark({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 64 64" className={cn("block size-6 shrink-0", className)}>
      <rect width="64" height="64" rx="15" fill="#1C1D22" />
      <rect x="0.5" y="0.5" width="63" height="63" rx="14.5" fill="none" className="stroke-transparent dark:stroke-white/15" />
      <path d="M14 21.5c5.5-2 11-1.6 16.5 1.6V45c-5.5-3-11-3.4-16.5-1.6Z" fill="#FFFFFF" />
      <path d="M50 21.5c-5.5-2-11-1.6-16.5 1.6V45c5.5-3 11-3.4 16.5-1.6Z" fill="#FFFFFF" fillOpacity="0.72" />
      <path d="M40 20.6V31l2.6-2.1 2.6 2.1V20.4Z" fill="#3CCFB2" />
    </svg>
  );
}

/** The name in the interface face: 14 px semibold. */
export function Wordmark({ className }: { className?: string }) {
  return <span className={cn("whitespace-nowrap text-[14px] font-semibold leading-none tracking-[-0.01em]", className)}>Learning OS</span>;
}
