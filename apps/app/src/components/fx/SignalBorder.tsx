import type { ComponentProps } from "react";
import { useMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";

/**
 * A 1.5 px border in the hybrid gradient, for the primary card on a screen (the omnibar).
 * Full motion: the gradient drifts slowly while the card has focus inside it. Otherwise: a still gradient.
 */
export function SignalBorder({ className, children, ...props }: ComponentProps<"div">) {
  const { full } = useMotion();
  return (
    <div
      className={cn(
        "rounded-card p-[1.5px] shadow-float transition-shadow focus-within:shadow-[0_0_0_4px_rgb(99_102_241/0.14),0_12px_40px_rgb(14_17_22/0.10)]",
        className,
      )}
      style={{
        background: "linear-gradient(100deg, #14B8A6, #6366F1, #14B8A6)",
        backgroundSize: full ? "200% 100%" : "100% 100%",
        animation: full ? "signal-drift 6s linear infinite" : undefined,
      }}
      {...props}
    >
      <div className="rounded-[12.5px] bg-surface">{children}</div>
      <style>{"@keyframes signal-drift{to{background-position:200% 0}}"}</style>
    </div>
  );
}
