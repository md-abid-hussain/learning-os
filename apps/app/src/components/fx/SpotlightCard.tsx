import type { ComponentProps, CSSProperties } from "react";
import Vendor from "./vendor/SpotlightCard";
import { useMotion } from "@/lib/motion";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

/**
 * Card with a pointer-following spotlight (React Bits SpotlightCard). Full motion: the spotlight. Reduced and off: a plain
 * token-styled card. Same box either way, so layout never changes with the Motion setting.
 */
export function SpotlightCard({ className, children, ...props }: ComponentProps<"div">) {
  const { full } = useMotion();
  const { theme } = useTheme();
  if (!full) {
    return (
      <div className={cn("rounded-card border border-line bg-surface p-6 shadow-card sm:p-7", className)} {...props}>
        {children}
      </div>
    );
  }
  return (
    <Vendor
      theme={theme}
      className={cn("!rounded-card !p-6 sm:!p-7", className)}
      style={
        {
          "--spotlight-card-surface": "var(--surface)",
          "--spotlight-card-border": "var(--line)",
          "--spotlight-card-shadow": "var(--shadow-1)",
        } as CSSProperties
      }
      {...props}
    >
      {children}
    </Vendor>
  );
}
