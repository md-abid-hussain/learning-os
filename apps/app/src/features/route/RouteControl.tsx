import type { RoutePref } from "@learning-os/kernel";
import { Cloud, CloudOff, Download, Laptop, LoaderCircle } from "lucide-react";
import { Popover } from "radix-ui";
import { useState } from "react";
import type { RouteState } from "@/components/ui/route-chip";
import { Segmented } from "@/components/ui/segmented";
import { Sheet } from "@/components/ui/sheet";
import { prepareDevice, setRoutePref } from "@/kernel/runtime";
import { cn } from "@/lib/utils";
import { RouteSheet } from "./RouteSheet";
import { useRoute } from "./useRoute";

const tones = {
  device: "bg-device-soft text-device",
  cloud: "bg-cloud-soft text-cloud",
  offline: "bg-surface-2 text-ink-2",
  downloading: "bg-device-soft text-device",
} as const;

/**
 * Kept for the welcome page's demonstration of routing. The control itself no longer draws a beam (design-approved.md §3).
 */
export function RouteBeam({ state }: { state: RouteState }) {
  const at = state.kind === "cloud" ? 1 : 0;
  return (
    <span aria-hidden="true" className="relative hidden h-4 w-14 shrink-0 min-[520px]:block">
      <span className="absolute inset-x-1 top-1/2 h-px -translate-y-1/2 bg-current opacity-30" />
      <span className="absolute top-1/2 -mt-1.5 size-3 rounded-full bg-current" style={{ left: `calc(${at * 100}% - ${at * 12}px)` }} />
    </span>
  );
}

const PREFS: readonly { value: RoutePref; label: string }[] = [
  { value: "auto", label: "Auto" },
  { value: "device", label: "Device first" },
  { value: "cloud", label: "Cloud first" },
];

const deviceLine = {
  ready: "Gemma 4, ready. Works offline.",
  downloadable: "Not set up yet. One download makes tutoring offline.",
  downloading: "Downloading the model.",
  unsupported: "This browser has no on-device model.",
  checking: "Checking this device.",
} as const;

/**
 * The route control (design-approved.md §3): a pill that says where answers run (On device in teal, Cloud in indigo, a
 * spinner while a call runs, Offline in grey). It opens a small popover with both sides, the preference and this week's
 * count. Details opens the full sheet (the last call and why, the allowance, recent calls).
 */
export function RouteControl() {
  const { state, label, runtime, week } = useRoute();
  const [details, setDetails] = useState(false);
  const [open, setOpen] = useState(false);
  const running = (state.kind === "device" || state.kind === "cloud") && Boolean(state.running);
  const device = runtime.device;
  return (
    <>
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger
          aria-label={label}
          className={cn("inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[8px] px-2.5 text-small font-medium transition-colors", tones[state.kind])}
        >
          {running ? (
            <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin" />
          ) : state.kind === "device" ? (
            <Laptop aria-hidden="true" className="size-3.5" />
          ) : state.kind === "cloud" ? (
            <Cloud aria-hidden="true" className="size-3.5" />
          ) : state.kind === "offline" ? (
            <CloudOff aria-hidden="true" className="size-3.5" />
          ) : (
            <Download aria-hidden="true" className="size-3.5" />
          )}
          <span>
            {state.kind === "device" && "On device"}
            {state.kind === "cloud" && "Cloud"}
            {state.kind === "offline" && "Offline"}
            {state.kind === "downloading" && `Setting up ${state.percent}%`}
          </span>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            align="end"
            sideOffset={8}
            className="z-50 flex w-[340px] max-w-[calc(100vw-24px)] flex-col gap-3.5 rounded-[12px] border border-line bg-surface p-4 text-ink shadow-float outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0"
          >
            <span className="text-body font-semibold">Where answers run</span>
            <div className="flex items-start gap-2.5">
              <span className="grid size-7 shrink-0 place-items-center rounded-[7px] bg-device-soft text-device">
                <Laptop aria-hidden="true" className="size-[15px]" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-small font-medium">This device</div>
                <div className="text-caption text-ink-2">
                  {device === "downloading" ? `Downloading the model, ${Math.round(runtime.downloadProgress * 100)}%.` : deviceLine[device]}
                </div>
              </div>
              {device === "ready" && <span className="text-caption font-medium text-success">Ready</span>}
              {device === "downloadable" && (
                <button type="button" onClick={() => void prepareDevice()} className="h-7 shrink-0 rounded-[7px] border border-line px-2.5 text-caption font-medium hover:bg-surface-2">
                  Set up
                </button>
              )}
            </div>
            <div className="flex items-start gap-2.5">
              <span className="grid size-7 shrink-0 place-items-center rounded-[7px] bg-cloud-soft text-cloud">
                <Cloud aria-hidden="true" className="size-[15px]" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-small font-medium">Cloud</div>
                <div className="text-caption text-ink-2">Gemini, for web search, long answers and other languages.</div>
              </div>
              <span className={cn("text-caption font-medium", runtime.online ? "text-success" : "text-ink-2")}>{runtime.online ? "Online" : "Offline"}</span>
            </div>
            <Segmented label="Where answers should run" options={PREFS} value={runtime.routePref} onChange={(v) => setRoutePref(v)} className="w-full [&>button]:flex-1" />
            <div className="flex items-center justify-between gap-3 text-caption text-ink-2">
              <span>{week.total > 0 ? `This week ${week.device} of ${week.total} answers stayed on this device.` : "Nothing has run yet this week."}</span>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  setDetails(true);
                }}
                className="shrink-0 font-medium text-ink underline decoration-ink-2/50 underline-offset-2 hover:decoration-ink"
              >
                Details
              </button>
            </div>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      <Sheet open={details} onOpenChange={setDetails}>
        <RouteSheet />
      </Sheet>
    </>
  );
}
