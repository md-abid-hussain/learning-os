import { m } from "motion/react";
import { dur, useMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";

interface PulseBeamProps {
  /** A call is in flight: a pulse travels along the track. */
  active: boolean;
  /** The winner colours the track once settled. */
  tone: "device" | "cloud" | "offline";
  className?: string;
}

const toneClass = { device: "bg-device", cloud: "bg-cloud", offline: "bg-offline" } as const;

/**
 * The route beam primitive: a thin track between the DEVICE and CLOUD ends. While `active` a pulse travels along it
 * (full motion only); settled, the track fills with the winner's colour. Reduced and off: colour change only.
 * The route control (P8) composes this; it carries no text, so the label and detail line stay in the control.
 */
export function PulseBeam({ active, tone, className }: PulseBeamProps) {
  const { full } = useMotion();
  return (
    <span aria-hidden="true" className={cn("relative block h-1 w-full overflow-hidden rounded-full bg-surface-2", className)}>
      <span className={cn("absolute inset-y-0 left-0 rounded-full transition-[width] duration-300", toneClass[tone], active ? "w-0" : "w-full")} />
      {active && full && (
        <m.span
          className="absolute inset-y-0 w-1/3 rounded-full"
          style={{ background: "var(--signal)" }}
          initial={{ left: "-33%" }}
          animate={{ left: "100%" }}
          transition={{ duration: dur.hero * 2, repeat: Infinity, ease: "linear" }}
        />
      )}
      {active && !full && <span className="absolute inset-y-0 left-0 w-1/2 rounded-full" style={{ background: "var(--signal)" }} />}
    </span>
  );
}
