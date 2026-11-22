import { useEffect, useRef, type ComponentType } from "react";
import { Link } from "react-router";
import { CircleAlert, Clock, Cloud, Cpu, Download, RefreshCw } from "lucide-react";
import { deviceView, type DeviceView } from "@/ai/deviceView";
import { prepareDevice, useRuntime, type RuntimeState } from "@/ai/runtime";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { ShareMeter } from "./ShareMeter";
import { isPhoneDevice } from "@/lib/platform";
import { cn } from "@/lib/utils";

interface ViewCopy {
  /** Chip label. */
  chip: string;
  /** Card heading and text (S1.8). */
  heading: string;
  text: string;
  icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  tone: "neutral" | "queued" | "device" | "cloud";
}

const COPY: Record<DeviceView, ViewCopy> = {
  checking: {
    chip: "Checking this device…",
    heading: "Checking this device…",
    text: "Seeing whether it can run the on-device model.",
    icon: Spinner,
    tone: "neutral",
  },
  "not-set-up": {
    chip: "Set up offline tutoring",
    heading: "Set up offline tutoring",
    text: "Download the on-device model once. It's a few gigabytes and can take a while. After that, hints, explanations and grading work without internet. You can keep using the app while it downloads.",
    icon: Download,
    tone: "neutral",
  },
  downloading: {
    chip: "Getting ready",
    heading: "Getting this device ready for offline tutoring",
    text: "You can keep studying. The cloud answers until this finishes.",
    icon: Download,
    tone: "neutral",
  },
  paused: {
    chip: "Download paused",
    heading: "Download paused",
    text: "You're offline. The download continues when you're back online.",
    icon: Clock,
    tone: "queued",
  },
  ready: {
    chip: "Offline tutoring ready",
    heading: "Offline tutoring is ready",
    text: "Hints, explanations and grading now run on this device, online or off. On-device answers are in English. Other languages use the cloud.",
    icon: Cpu,
    tone: "device",
  },
  "cloud-only": {
    chip: "Cloud tutoring",
    heading: "This device will use cloud tutoring",
    text: "Everything works while you're online. Offline tutoring needs Chrome on a capable desktop or laptop.",
    icon: Cloud,
    tone: "cloud",
  },
  "no-space": {
    chip: "Not enough space",
    heading: "Not enough storage space",
    text: "The on-device model needs a few gigabytes free. Free up space, then try again. Cloud tutoring works meanwhile.",
    icon: CircleAlert,
    tone: "queued",
  },
  stopped: {
    chip: "Download stopped",
    heading: "The download stopped",
    text: "Something interrupted it. Try again; it continues from where it stopped. Cloud tutoring works meanwhile.",
    icon: CircleAlert,
    tone: "queued",
  },
};

const TONE_BADGE = { neutral: "neutral", queued: "queued", device: "device", cloud: "cloud" } as const;

function percent(runtime: Pick<RuntimeState, "downloadProgress">) {
  return Math.round(runtime.downloadProgress * 100);
}

/** The chip's label, with the live percentage while downloading. */
export function chipLabel(view: DeviceView, runtime: Pick<RuntimeState, "downloadProgress">): string {
  return view === "downloading" ? `Getting ready · ${percent(runtime)}%` : COPY[view].chip;
}

/**
 * The status-bar chip for the on-device model. It opens the device settings. A phone runs the phone web app
 * with no on-device model, so no chip is shown there.
 */
export function ModelChip({ to }: { to: string }) {
  const runtime = useRuntime();
  if (isPhoneDevice) return null;
  const view = deviceView(runtime);
  const copy = COPY[view];
  const label = chipLabel(view, runtime);
  const Icon = copy.icon;
  return (
    <Badge asChild variant={TONE_BADGE[copy.tone]} className="h-8 gap-1.5 border px-3 text-caption pointer-coarse:h-11 [&>svg]:size-4">
      <Link to={to} aria-label={`${label}. Device settings`}>
        {view === "downloading" ? <ProgressRing value={runtime.downloadProgress} /> : <Icon aria-hidden className="size-4" />}
        {label}
      </Link>
    </Badge>
  );
}

/** A small SVG ring for the chip; it updates in steps under reduced motion. */
function ProgressRing({ value }: { value: number }) {
  const r = 6;
  const c = 2 * Math.PI * r;
  return (
    <svg aria-hidden viewBox="0 0 16 16" className="size-4 -rotate-90">
      <circle cx="8" cy="8" r={r} fill="none" stroke="currentColor" strokeOpacity={0.25} strokeWidth="2" />
      <circle
        cx="8"
        cy="8"
        r={r}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - value)}
        className="transition-[stroke-dashoffset] motion-reduce:transition-none"
      />
    </svg>
  );
}

export interface ModelStatusProps {
  className?: string;
  /** Today shows a "Not now" button in the not-set-up state; other places don't. */
  onNotNow?: () => void;
  /** Overrides the default "Get this device ready" start action (onboarding moves on after starting). */
  onStart?: () => void;
  /** Adds the one-line on-device share of recent answers. Default off: Today and onboarding show the plain card. */
  showShare?: boolean;
}

/**
 * The on-device model card: checking, not set up, downloading, paused, ready, cloud only, not enough
 * space, or stopped. State comes only from the runtime, so the card and the chip always agree.
 * On a phone it is replaced by PhoneCloudCard.
 */
export function ModelStatus({ className, onNotNow, onStart, showShare = false }: ModelStatusProps) {
  const runtime = useRuntime();
  if (isPhoneDevice) return <PhoneCloudCard className={className} />;
  const view = deviceView(runtime);
  const copy = COPY[view];
  const Icon = copy.icon;
  const headingId = `model-status-${view}`;
  // A button here (Get this device ready, Try again) disappears when the state changes. Focus stays on the card by moving
  // to the new heading, instead of dropping to the page.
  const refocus = useRef(false);
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    document.getElementById(headingId)?.focus();
  }, [headingId]);
  const start = () => {
    refocus.current = true;
    (onStart ?? (() => void prepareDevice()))();
  };

  return (
    <section aria-labelledby={headingId} className={cn("rounded-lg border bg-card p-5 text-card-foreground", className)}>
      <div className="flex gap-4">
        <div
          aria-hidden
          className={cn(
            "grid size-10 shrink-0 place-items-center rounded-lg",
            copy.tone === "device" && "bg-run-device-bg text-run-device",
            copy.tone === "cloud" && "bg-run-cloud-bg text-run-cloud",
            copy.tone === "queued" && "bg-run-queued-bg text-run-queued",
            copy.tone === "neutral" && "bg-muted text-foreground",
          )}
        >
          <Icon aria-hidden className="size-5" />
        </div>
        <div className="min-w-0 flex-1 space-y-3">
          <div className="space-y-1">
            <h2 id={headingId} tabIndex={-1} className="font-display text-title-s font-semibold">
              {copy.heading}
            </h2>
            <p className="text-body text-muted-foreground">{copy.text}</p>
          </div>

          {showShare && <ShareMeter compact />}

          {(view === "downloading" || view === "paused") && (
            <div className="space-y-2">
              <Progress
                value={percent(runtime)}
                aria-label="Model download"
                tone={view === "paused" ? "queued" : "device"}
                className="h-2"
              />
              <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-caption text-muted-foreground">
                <span className="tabular-nums">{percent(runtime)}% downloaded</span>
                {view === "downloading" && <span>Keep this tab open, or install the app</span>}
              </div>
            </div>
          )}

          {view === "not-set-up" && (
            <div className="flex flex-wrap gap-2 @max-[560px]/stage:flex-col">
              <Button onClick={start} disabled={!runtime.online} className="pointer-coarse:h-11" aria-describedby={!runtime.online ? "download-offline-hint" : undefined}>
                Get this device ready
              </Button>
              {onNotNow && (
                <Button variant="ghost" onClick={onNotNow} className="pointer-coarse:h-11">
                  Not now
                </Button>
              )}
              {!runtime.online && (
                <p id="download-offline-hint" className="w-full text-caption text-muted-foreground">
                  Downloading needs the internet.
                </p>
              )}
            </div>
          )}

          {(view === "no-space" || view === "stopped") && (
            <Button size="sm" variant="secondary" onClick={start} className="pointer-coarse:h-11">
              <RefreshCw aria-hidden />
              Try again
            </Button>
          )}
          {onNotNow && view !== "not-set-up" && (
            <Button variant="ghost" onClick={onNotNow} className="pointer-coarse:h-11">
              Not now
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}

/** What a phone shows in place of the model card: it has no on-device model and no download. */
export function PhoneCloudCard({ className }: { className?: string }) {
  return (
    <section aria-labelledby="phone-cloud-heading" className={cn("rounded-lg border bg-card p-5 text-card-foreground", className)}>
      <div className="flex gap-4">
        <div aria-hidden className="grid size-10 shrink-0 place-items-center rounded-lg bg-run-cloud-bg text-run-cloud">
          <Cloud className="size-5" />
        </div>
        <div className="space-y-1">
          <h2 id="phone-cloud-heading" className="font-display text-title-s font-semibold">
            Tutoring on this phone uses the cloud
          </h2>
          <p className="text-body text-muted-foreground">
            Hints, explanations and grading need a connection here. Reading, cards and multiple-choice practice work offline once a pack is downloaded.
          </p>
        </div>
      </div>
    </section>
  );
}
