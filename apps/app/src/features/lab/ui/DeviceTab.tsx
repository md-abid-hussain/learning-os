import { CheckCircle2, CircleAlert, CircleDashed } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { coldStartSentence, firstWordSentence } from "@/kernel/deviceSpeed";
import { isPhoneDevice } from "@/kernel/platform";
import { devPanelEnabled } from "@/kernel/startSwitches";
import { prepareDevice, refreshDeviceStatus, useRuntime } from "@/kernel/runtime";
import { cn } from "@/lib/utils";
import { MIN_CHROME } from "@/features/welcome/deviceVerdict";
import { StartSwitches } from "./StartSwitches";

/** Free disk to install the model (the welcome FAQ says the same). */
const FREE_DISK_GB = 20;

type Check = { label: string; state: "ok" | "no" | "wait"; detail: string };

const chromeVersion = (): number | null => {
  const m = /Chrome\/(\d+)/.exec(navigator.userAgent);
  return m ? Number(m[1]) : null;
};

/** Is this device ready to tutor offline: the browser, the model API, the model download, free space, and the speed measured so far. */
export function DeviceTab() {
  const runtime = useRuntime();
  const [space, setSpace] = useState<{ free: number } | null>(null);

  useEffect(() => {
    void navigator.storage?.estimate?.().then((e) => setSpace({ free: Math.max(0, (e.quota ?? 0) - (e.usage ?? 0)) }));
    void refreshDeviceStatus();
  }, []);

  const version = chromeVersion();
  const hasApi = typeof (globalThis as { LanguageModel?: unknown }).LanguageModel !== "undefined";
  const gb = space ? space.free / 1024 ** 3 : null;
  const checks: Check[] = [
    { label: "Browser", state: isPhoneDevice ? "no" : version !== null && version >= MIN_CHROME ? "ok" : "no", detail: isPhoneDevice ? "Phones use the cloud: Chrome on a laptop runs the on-device model." : version === null ? "This is not Chrome. On-device tutoring needs Chrome on a laptop or desktop." : version >= MIN_CHROME ? `Chrome ${version}.` : `Chrome ${version} is too old. Update to Chrome ${MIN_CHROME} or later.` },
    { label: "On-device model API", state: hasApi ? "ok" : "no", detail: hasApi ? "Chrome's built-in model is available to this page." : "This browser does not offer the built-in model API." },
    { label: "Free space", state: gb === null ? "wait" : gb >= FREE_DISK_GB ? "ok" : "no", detail: gb === null ? "Checking…" : `${gb.toFixed(1)} GB free. Installing the model needs ${FREE_DISK_GB} GB of free disk; about 3 GB of GPU memory is recommended.` },
    {
      label: "Model",
      state: runtime.device === "ready" ? "ok" : runtime.device === "downloading" || runtime.device === "checking" ? "wait" : "no",
      detail: runtime.device === "ready" ? "Downloaded and ready." : runtime.device === "downloading" ? `Downloading, ${Math.round(runtime.downloadProgress * 100)}%.` : runtime.device === "downloadable" ? "Not downloaded yet." : runtime.device === "checking" ? "Checking…" : "Not available on this device.",
    },
    { label: "Speed", state: runtime.deviceSpeed === "fast" ? "ok" : runtime.deviceSpeed === "slow" ? "no" : "wait", detail: [firstWordSentence(runtime.firstWordMs) ?? "Measured after the first few answers on this device.", coldStartSentence(runtime.coldStartMs)].filter(Boolean).join(". ").replace(/\.\.$/, ".") },
  ];

  return (
    <div className="flex max-w-[720px] flex-col gap-6">
      <ul className="flex flex-col gap-2.5">
        {checks.map((c) => (
          <li key={c.label} className="flex items-start gap-3 rounded-[12px] border border-line p-4">
            {c.state === "ok" ? <CheckCircle2 aria-label="OK" className="mt-0.5 size-5 shrink-0 text-success" /> : c.state === "no" ? <CircleAlert aria-label="Needs attention" className="mt-0.5 size-5 shrink-0 text-warn" /> : <CircleDashed aria-label="Checking" className="mt-0.5 size-5 shrink-0 text-ink-2" />}
            <div className="min-w-0">
              <div className="text-body font-medium">{c.label}</div>
              <div className={cn("text-small", c.state === "no" ? "text-ink" : "text-ink-2")}>{c.detail}</div>
            </div>
          </li>
        ))}
      </ul>
      {runtime.deviceError && <p className="text-small text-danger">{runtime.deviceError === "space" ? "There is not enough free space for the model." : "The download stopped. You can try again."}</p>}
      <div className="flex flex-wrap gap-3">
        {(runtime.device === "downloadable" || runtime.deviceError) && <Button onClick={() => void prepareDevice()}>Set up offline tutoring</Button>}
        <Button variant="outline" onClick={() => void refreshDeviceStatus()}>
          Check again
        </Button>
      </div>
      {devPanelEnabled() && <StartSwitches />}
      <p className="text-small text-ink-2">Everything still works without the model: the cloud does the work. With it, hints, grading, flashcards and short answers run here, offline and private.</p>
    </div>
  );
}
