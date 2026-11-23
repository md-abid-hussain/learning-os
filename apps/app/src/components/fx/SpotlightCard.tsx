import { useRef, type ComponentProps, type PointerEvent } from "react";
import { useMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";

/**
 * A card with a soft glow that follows the pointer. Pointer devices at full motion only;
 * keyboard, touch, reduced and off render a plain card. The glow is decoration: focus styling does not depend on it.
 */
export function SpotlightCard({ className, children, ...props }: ComponentProps<"div">) {
  const { full } = useMotion();
  const ref = useRef<HTMLDivElement>(null);

  function onMove(e: PointerEvent<HTMLDivElement>) {
    if (!full || e.pointerType !== "mouse" || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    ref.current.style.setProperty("--mx", `${e.clientX - r.left}px`);
    ref.current.style.setProperty("--my", `${e.clientY - r.top}px`);
  }

  return (
    <div
      ref={ref}
      onPointerMove={onMove}
      className={cn(
        "group/spot relative overflow-hidden rounded-card border border-line bg-surface shadow-card",
        className,
      )}
      {...props}
    >
      {full && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover/spot:opacity-100"
          style={{
            background:
              "radial-gradient(320px circle at var(--mx, 50%) var(--my, 0%), rgb(99 102 241 / 0.10), rgb(20 184 166 / 0.06) 45%, transparent 70%)",
          }}
        />
      )}
      <div className="relative">{children}</div>
    </div>
  );
}
