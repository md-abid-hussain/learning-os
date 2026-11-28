import { Cloud, CloudOff, Laptop } from "lucide-react";
import { cn } from "@/lib/utils";

const STOPS = [
  { tone: "device", label: "On device", line: "Gemma 4 answers. No connection needed.", Icon: Laptop },
  { tone: "cloud", label: "Cloud", line: "Gemini answers when your device can't.", Icon: Cloud },
  { tone: "offline", label: "Offline", line: "No signal: a device with the model keeps going.", Icon: CloudOff },
] as const;

const pill = {
  device: "bg-device-soft text-device",
  cloud: "bg-cloud-soft text-cloud",
  offline: "bg-surface-2 text-ink-2",
} as const;

/**
 * Where answers run, as a picture (docs/redesign/mockups/Welcome): the three pills the top bar shows, each with one line.
 * Still, no beam and no cycling (design-approved.md §3). It carries no data and says so.
 */
export function RouteDemo({ className, divider = false }: { className?: string; /** A rule above the note, for the hero card. */ divider?: boolean }) {
  return (
    <figure className={cn("m-0 flex flex-col gap-2.5 text-left", className)} aria-label="How a question is routed">
      {STOPS.map(({ tone, label, line, Icon }) => (
        <div key={tone} className="flex items-center gap-3">
          <span className="flex w-24 shrink-0">
            <span className={cn("inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-[8px] px-2.5 text-small font-medium", pill[tone])}>
              <Icon aria-hidden="true" className="size-3.5" />
              {label}
            </span>
          </span>
          <span className="min-w-0 text-small text-ink-2">{line}</span>
        </div>
      ))}
      <p className={cn("mt-1 text-caption text-ink-2", divider && "border-t border-line pt-2.5")}>
        An illustration of how answers are routed on a device with the model, not the state of this browser.
      </p>
      <figcaption className="sr-only">The route chip names where each answer ran: this device, the cloud, or offline.</figcaption>
    </figure>
  );
}
