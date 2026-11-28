import { Cloud, CloudOff } from "lucide-react";
import { useEffect, useState } from "react";
import { PulseBeam } from "@/components/fx";
import { useMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";

type Stop = { tone: "device" | "cloud" | "offline"; label: string; line: string };

const STOPS: readonly Stop[] = [
  { tone: "device", label: "On this device", line: "Gemma 4 answers. No connection needed." },
  { tone: "cloud", label: "Cloud", line: "Gemini answers when your device can't." },
  { tone: "offline", label: "Offline", line: "No signal: a device with the model keeps going." },
];

const chip = {
  device: "bg-device-soft text-device",
  cloud: "bg-cloud-soft text-cloud",
  offline: "bg-offline-soft text-offline",
} as const;

/**
 * The route beam, as a demonstration: a thin track between DEVICE and CLOUD with a pulse, and the chip the app shows for the
 * winner. It steps through the three states in full motion; otherwise it rests on the first. It carries no data: it is the
 * picture of the idea, and says so.
 */
export function RouteDemo({ className }: { className?: string }) {
  const { full } = useMotion();
  const [i, setI] = useState(0);
  const [moving, setMoving] = useState(false);
  useEffect(() => {
    if (!full) return;
    let step = 0;
    let settle: ReturnType<typeof setTimeout>;
    const id = setInterval(() => {
      step = (step + 1) % STOPS.length;
      setMoving(true);
      settle = setTimeout(() => {
        setI(step);
        setMoving(false);
      }, 900);
    }, 3200);
    return () => {
      clearInterval(id);
      clearTimeout(settle);
    };
  }, [full]);
  const s = STOPS[i]!;
  return (
    <figure className={cn("flex flex-col gap-3", className)} aria-label="How a question is routed">
      <div className="flex items-center gap-3 text-caption font-medium text-ink-2">
        <span className="shrink-0">Device</span>
        <PulseBeam active={moving} tone={s.tone} />
        <span className="shrink-0">Cloud</span>
      </div>
      <div className="flex flex-wrap items-center gap-3" aria-live="off">
        <span className={cn("inline-flex h-9 items-center gap-2 rounded-full px-3.5 text-small font-medium transition-colors duration-300", chip[s.tone])}>
          {s.tone === "device" && <span aria-hidden="true" className="size-2 rounded-full bg-device" />}
          {s.tone === "cloud" && <Cloud aria-hidden="true" className="size-4" />}
          {s.tone === "offline" && <CloudOff aria-hidden="true" className="size-4" />}
          {s.label}
        </span>
        <span className="text-small text-ink-2">{s.line}</span>
      </div>
      <p className="text-caption text-ink-2">An illustration of how answers are routed on a device with the model, not the state of this browser.</p>
      <figcaption className="sr-only">The route chip names where each answer ran: this device, the cloud, or offline.</figcaption>
    </figure>
  );
}
