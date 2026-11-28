import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/**
 * A card: one bordered surface, no glow (Nov 28 redesign §12: the pointer spotlight and soft-shadow card kit read as a
 * template). The name stays so screens need no change. A card that holds a link shows a quiet border change on hover; a
 * card that is only content does not move at all.
 */
export function SpotlightCard({ className, children, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "relative rounded-card border border-line bg-surface p-5 transition-colors duration-150 has-[a]:hover:border-ink-2/45 sm:p-6",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}
