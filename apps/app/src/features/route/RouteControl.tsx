import { Cloud, CloudOff, Download } from "lucide-react";
import { m } from "motion/react";
import { useState } from "react";
import type { RouteState } from "@/components/ui/route-chip";
import { Sheet, SheetTrigger } from "@/components/ui/sheet";
import { spring, useMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { RouteSheet } from "./RouteSheet";
import { useRoute } from "./useRoute";

const tones = {
  device: "bg-device-soft text-device",
  cloud: "bg-cloud-soft text-cloud",
  offline: "bg-offline-soft text-offline",
  downloading: "bg-device-soft text-device",
} as const;

/**
 * The two ends and the dot between them (design-direction §6, "route beam"). The dot springs to the end a call is going
 * to, pulses while it runs and settles there, so a handoff is something you see. Reduced motion: the dot just moves.
 */
export function RouteBeam({ state }: { state: RouteState }) {
  const { full } = useMotion();
  const running = (state.kind === "device" || state.kind === "cloud") && state.running;
  const at = state.kind === "cloud" ? 1 : 0;
  return (
    <span aria-hidden="true" className="relative hidden h-4 w-14 shrink-0 min-[520px]:block">
      <span className="absolute inset-x-1 top-1/2 h-px -translate-y-1/2 bg-current opacity-30" />
      <span className="absolute left-0 top-1/2 size-1.5 -translate-y-1/2 rounded-full bg-current opacity-40" />
      <span className="absolute right-0 top-1/2 size-1.5 -translate-y-1/2 rounded-full bg-current opacity-40" />
      <m.span
        className={cn("absolute top-1/2 size-3 -mt-1.5 rounded-full bg-current", running && full && "shadow-[0_0_0_4px_color-mix(in_srgb,currentColor_20%,transparent)]")}
        initial={false}
        animate={{ left: `calc(${at * 100}% - ${at * 12}px)`, scale: running && full ? [1, 1.25, 1] : 1 }}
        transition={full ? { left: spring, scale: running ? { duration: 0.9, repeat: Infinity } : { duration: 0.2 } } : { duration: 0 }}
      />
    </span>
  );
}

/**
 * The route control: top bar, every screen (product-spec §3.8). Shows where AI runs now or would run, animates while a call
 * is in flight, and opens the sheet. Colour is never the only signal: each state also has its own icon and label.
 */
export function RouteControl() {
  const { state, label, runtime } = useRoute();
  const [open, setOpen] = useState(false);
  const detail = state.detail ? <span className="hidden font-mono text-mono font-normal min-[1180px]:inline">{state.detail}</span> : null;
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger
        className={cn(
          "inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-full px-3 text-small sm:gap-2.5 sm:px-4 font-medium transition-colors",
          tones[state.kind],
        )}
      >
        {state.kind === "device" && <span aria-hidden="true" className="size-2 rounded-full bg-device" />}
        {state.kind === "cloud" && <Cloud aria-hidden="true" className="size-4" />}
        {state.kind === "offline" && <CloudOff aria-hidden="true" className="size-4" />}
        {state.kind === "downloading" && <Download aria-hidden="true" className="size-4" />}
        <span>
          {state.kind === "device" && "On this device"}
          {state.kind === "cloud" && "Cloud"}
          {state.kind === "offline" && "Offline"}
          {state.kind === "downloading" && `Setting up ${state.percent}%`}
        </span>
        {detail}
        <span className="sr-only">{label}</span>
        {state.kind !== "offline" && state.kind !== "downloading" && <RouteBeam state={state} />}
        {runtime.inflight.length > 1 && <span className="rounded-full bg-ink px-1.5 text-caption text-paper">{runtime.inflight.length}</span>}
      </SheetTrigger>
      <RouteSheet />
    </Sheet>
  );
}
