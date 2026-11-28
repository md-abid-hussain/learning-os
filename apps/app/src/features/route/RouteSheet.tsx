import type { RoutePref, Trace } from "@learning-os/kernel";
import { ChevronDown, Download, RotateCw } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { ShimmerLines } from "@/components/fx";
import { prepareDevice, refreshDeviceStatus, rememberedTask, runOtherWay, setRoutePref } from "@/kernel/runtime";
import { firstWordSentence } from "@/kernel/deviceSpeed";
import { cn } from "@/lib/utils";
import { kindLabel, reasonSentence } from "./model";
import { ResultChip } from "./ResultChip";
import { useRoute } from "./useRoute";
import { displayLocale } from "@/lib/locale";

const PREFS: { value: RoutePref; label: string; hint: string }[] = [
  { value: "auto", label: "Automatic", hint: "Recommended. Learning OS picks per task and says why." },
  { value: "device", label: "Prefer this device", hint: "Private and free. Tasks only the cloud can do still go there." },
  { value: "cloud", label: "Prefer the cloud", hint: "Fastest on a slow device. Uses today's allowance." },
];

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2.5 border-t border-line pt-[18px]">
      <h3 className="text-small font-semibold text-ink-2">{title}</h3>
      {children}
    </section>
  );
}

const resetClock = new Intl.DateTimeFormat(displayLocale(), { hour: "numeric", minute: "2-digit" });

/** The device and cloud sheet (product-spec §3.8): the last call and why, preference, this device, the allowance, the trace list. */
export function RouteSheet() {
  const { runtime, week, allowance, aiConfigured } = useRoute();
  const last = runtime.traces[0];
  const deviceShare = week.total > 0 ? Math.round((week.device / week.total) * 100) : null;
  const firstWord = firstWordSentence(runtime.firstWordMs);

  return (
    <SheetContent className="gap-5 overflow-y-auto">
      <div className="flex flex-col gap-1 pr-10">
        <SheetTitle className="text-h3 font-semibold">Device and cloud</SheetTitle>
        <SheetDescription className="text-small text-ink-2">Where your AI runs, and why. Every answer shows the same chip.</SheetDescription>
      </div>

      <Section title="Now">
        {last ? (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <ResultChip trace={last} />
              <span className="text-small text-ink-2">{kindLabel(last.kind)}</span>
            </div>
            <p className="text-body">{reasonSentence(last)}</p>
          </div>
        ) : (
          <p className="rounded-card border border-dashed border-line p-4 text-ink-2">
            Nothing has run yet. Ask something on Home and this shows where it ran and why.
          </p>
        )}
      </Section>

      <Link to="/settings/device" className="-mt-1 inline-flex h-8 items-center self-start whitespace-nowrap rounded-[8px] border border-line px-3 text-small font-medium hover:bg-surface-2">
        Open device and cloud
      </Link>

      <Section title="Preference">
        <div role="radiogroup" aria-label="Where AI should run" className="flex flex-col gap-2">
          {PREFS.map((p) => (
            <button
              key={p.value}
              type="button"
              role="radio"
              aria-checked={runtime.routePref === p.value}
              onClick={() => setRoutePref(p.value)}
              className={cn(
                "flex flex-col items-start rounded-card border p-3.5 text-left transition-colors",
                runtime.routePref === p.value ? "border-ink bg-surface-2" : "border-line hover:bg-surface-2",
              )}
            >
              <span className="text-body font-medium">{p.label}</span>
              <span className="text-small text-ink-2">{p.hint}</span>
            </button>
          ))}
        </div>
      </Section>

      <Section title="This device">
        <DeviceBlock runtime={runtime} firstWord={firstWord} />
      </Section>

      <Section title="Cloud allowance">
        {aiConfigured ? (
          <div className="flex flex-col gap-2">
            <div className="flex items-baseline gap-2">
              <span className="text-h2 font-semibold tabular-nums">{allowance.left}</span>
              <span className="text-ink-2">of {allowance.limit} calls left today</span>
            </div>
            <div className="h-1 overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
              <div className="h-full rounded-full bg-cloud" style={{ width: `${Math.min(100, (allowance.used / allowance.limit) * 100)}%` }} />
            </div>
            <p className="text-small text-ink-2">Starts again at {resetClock.format(allowance.resetsAt)}. Counted on this device, since the free plan has no server to count for you.</p>
            {deviceShare !== null && (
              <p className="text-small text-ink-2">
                {week.device} of {week.total} calls this week stayed on this device ({deviceShare}%), so they cost nothing and left nothing.
              </p>
            )}
          </div>
        ) : (
          <p className="text-ink-2">Cloud AI is not configured in this build, so everything that can run on the device does.</p>
        )}
      </Section>

      <section className="border-t border-line pt-[18px]">
        <details className="group">
          <summary className="flex cursor-pointer list-none items-center justify-between text-small font-semibold text-ink-2 [&::-webkit-details-marker]:hidden">
            <span>Recent calls ({Math.min(20, runtime.traces.length)})</span>
            <ChevronDown aria-hidden="true" className="size-4 transition-transform group-open:rotate-180" />
          </summary>
          {runtime.traces.length === 0 ? (
            <p className="mt-3 text-ink-2">The last 20 calls appear here, each with a way to run it again the other way.</p>
          ) : (
            <ul className="mt-3 flex flex-col gap-2">
              {runtime.traces.slice(0, 20).map((t) => (
                <TraceRow key={`${t.taskId}-${t.startedAt}`} trace={t} />
              ))}
            </ul>
          )}
        </details>
      </section>
    </SheetContent>
  );
}

function DeviceBlock({ runtime, firstWord }: { runtime: ReturnType<typeof useRoute>["runtime"]; firstWord: string | null }) {
  const { device } = runtime;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-body">
        {device === "ready" && "Ready. On-device tutoring works offline."}
        {device === "downloadable" && "Not set up yet. One download makes tutoring private and offline."}
        {device === "downloading" && `Downloading the model, ${Math.round(runtime.downloadProgress * 100)}%.`}
        {device === "unsupported" && "This browser has no on-device model, so the cloud does the work. Chrome on a laptop can run one."}
        {device === "checking" && "Checking this device."}
      </p>
      {device === "downloading" && (
        <div className="h-1.5 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuenow={Math.round(runtime.downloadProgress * 100)} aria-valuemin={0} aria-valuemax={100} aria-label="Model download">
          <div className="h-full rounded-full bg-device transition-[width]" style={{ width: `${runtime.downloadProgress * 100}%` }} />
        </div>
      )}
      {runtime.deviceError && (
        <p className="text-small text-danger">
          {runtime.deviceError === "space" ? "There is not enough free disk space for the model (20 GB is needed to install it)." : "The download stopped. You can try again."}
        </p>
      )}
      {firstWord && <p className="text-small text-ink-2">{firstWord}</p>}
      {(device === "downloadable" || runtime.deviceError) && (
        <Button onClick={() => void prepareDevice()} className="self-start">
          <Download aria-hidden="true" className="size-4" /> Set up offline tutoring
        </Button>
      )}
      {device === "unsupported" && (
        <Button variant="outline" onClick={() => void refreshDeviceStatus()} className="self-start">
          Check again
        </Button>
      )}
    </div>
  );
}

function TraceRow({ trace }: { trace: Trace }) {
  const [open, setOpen] = useState(false);
  const [other, setOther] = useState<{ status: "running" | "done" | "failed"; text?: string; trace?: Trace } | null>(null);
  const canRerun = Boolean(rememberedTask(trace.taskId));
  const flip = trace.target === "device" ? "cloud" : "this device";

  async function rerun() {
    setOther({ status: "running" });
    try {
      const result = await runOtherWay(trace, (chunk) => setOther((o) => ({ status: "running", text: (o?.text ?? "") + chunk })));
      if (result && result.status === "done") setOther({ status: "done", text: result.text, trace: result.trace });
      else setOther({ status: "failed" });
    } catch {
      setOther({ status: "failed" });
    }
  }

  return (
    <li className="rounded-card border border-line">
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex w-full flex-wrap items-center gap-2 p-3 text-left">
        <span className="text-small font-medium">{kindLabel(trace.kind)}</span>
        <ResultChip trace={trace} />
        <ChevronDown aria-hidden="true" className={cn("ml-auto size-4 text-ink-2 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="flex flex-col gap-2 px-3 pb-3">
          <p className="text-small text-ink-2">
            {reasonSentence(trace)} <span className="tabular-nums">{trace.inTokensEst + trace.outTokensEst} tokens</span>
          </p>
          <div>
            <Button variant="outline" size="sm" disabled={!canRerun || other?.status === "running"} onClick={() => void rerun()} title={canRerun ? undefined : "Only calls from this visit can be run again"}>
              <RotateCw aria-hidden="true" className={cn("size-3.5", other?.status === "running" && "animate-spin")} /> Run on {flip}
            </Button>
          </div>
          {other?.status === "running" && !other.text && <ShimmerLines lines={2} />}
          {other?.text !== undefined && other.text !== "" && (
            <div className="flex flex-col gap-2 rounded-control bg-surface-2 p-3" aria-live="polite">
              {other.trace && <ResultChip trace={other.trace} className="self-start" />}
              <p className="line-clamp-6 whitespace-pre-wrap text-small">{other.text}</p>
            </div>
          )}
          {other?.status === "failed" && <p className="text-small text-danger">That did not run. {flip === "cloud" ? "Check the connection." : "The device model may not be ready."}</p>}
        </div>
      )}
    </li>
  );
}
