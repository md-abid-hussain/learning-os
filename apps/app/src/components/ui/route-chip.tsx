import { Cloud, CloudOff, Download } from "lucide-react";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/** The six states of docs/redesign/design-direction.md §6. */
export type RouteState =
  | { kind: "device"; detail: string; running?: boolean }
  | { kind: "cloud"; detail: string; running?: boolean }
  | { kind: "offline"; detail: string }
  | { kind: "downloading"; detail: string; percent: number };

const base =
  "inline-flex h-10 items-center gap-2.5 whitespace-nowrap rounded-full px-4 text-small font-medium transition-colors";

/**
 * Compact route control for the top bar (label plus detail line). P8 builds the full control (beam, sheet, trace) on top of
 * this: it owns `features/route`. Colour is never the only signal: each state also has its own icon and label.
 */
export function RouteChip({ state, className, ...props }: { state: RouteState } & ComponentProps<"button">) {
  const detail = <span className="hidden font-mono text-mono font-normal opacity-90 min-[1100px]:inline">{state.detail}</span>;
  let content;
  let tone: string;
  switch (state.kind) {
    case "device":
      tone = "bg-device-soft text-device";
      content = (
        <>
          <span aria-hidden="true" className={cn("size-2 rounded-full bg-device", state.running && "animate-pulse")} />
          <span>On this device</span>
          {detail}
        </>
      );
      break;
    case "cloud":
      tone = "bg-cloud-soft text-cloud";
      content = (
        <>
          <Cloud aria-hidden="true" className="size-4" />
          <span>Cloud</span>
          {detail}
        </>
      );
      break;
    case "offline":
      tone = "bg-offline-soft text-offline";
      content = (
        <>
          <CloudOff aria-hidden="true" className="size-4" />
          <span>Offline</span>
          {detail}
        </>
      );
      break;
    case "downloading":
      tone = "bg-device-soft text-device";
      content = (
        <>
          <Download aria-hidden="true" className="size-4" />
          <span>Setting up {state.percent}%</span>
        </>
      );
      break;
  }
  return (
    <button type="button" className={cn(base, tone, className)} {...props}>
      {content}
    </button>
  );
}
