import { cn } from "@/lib/utils";

/**
 * The stand-in logo: a plain ink square with a highlighter stroke (the final mark is still open).
 * Colours come from the theme: `inverse` for the ink, `mark` for the highlighter.
 */
export function ProductMark({ className, label }: { className?: string; label?: string }) {
  return (
    <svg
      viewBox="0 0 48 48"
      className={cn("shrink-0", className)}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    >
      <rect width="48" height="48" rx="10" className="fill-inverse" />
      <rect x="11" y="15" width="26" height="8" rx="2" className="fill-mark" />
      <rect x="11" y="28" width="18" height="4" rx="2" className="fill-inverse-foreground" />
    </svg>
  );
}
