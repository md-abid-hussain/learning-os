import { CheckCircle2, CircleAlert, CircleDashed } from "lucide-react";
import { useEffect } from "react";
import { isPhoneDevice } from "@/kernel/platform";
import { refreshDeviceStatus, useRuntime } from "@/kernel/runtime";
import { cn } from "@/lib/utils";
import { CHROME_FLAGS, chromeMajorOf, deviceVerdict } from "./deviceVerdict";

/** Whether this browser can run Gemma 4 on the device, with the setup steps when it could after a change. Reads Chrome's availability only; nothing is downloaded here. */
export function DeviceCheck({ className }: { className?: string }) {
  const { device } = useRuntime();
  useEffect(() => {
    void refreshDeviceStatus();
  }, []);
  const verdict = deviceVerdict({
    status: device,
    isPhone: isPhoneDevice,
    chromeMajor: chromeMajorOf(navigator.userAgent),
    hasApi: typeof (globalThis as { LanguageModel?: unknown }).LanguageModel !== "undefined",
  });
  const Icon = verdict.tone === "device" ? CheckCircle2 : verdict.tone === "wait" ? CircleDashed : CircleAlert;
  return (
    <section aria-label="Gemma 4 on this browser" className={cn("flex flex-col gap-3 text-left", className)}>
      <div role="status" className="flex items-start gap-3">
        <Icon aria-hidden="true" strokeWidth={1.75} className={cn("mt-px size-[18px] shrink-0", verdict.tone === "device" ? "text-device" : verdict.tone === "offline" ? "text-warn" : "text-ink-2")} />
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="text-body font-medium">{verdict.headline}</p>
          <p className="text-small text-ink-2">{verdict.detail}</p>
        </div>
      </div>
      {verdict.steps && (
        <details className="ml-[30px] rounded-[8px] bg-surface-2 px-3.5 pb-3 pt-2.5 text-small leading-5">
          <summary className="cursor-pointer font-medium">How to switch it on</summary>
          <ol className="mt-2 list-decimal pl-5 text-ink-2">
            {verdict.steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
          <ul className="mt-2.5 flex flex-col gap-0.5 font-mono text-caption leading-[18px] text-ink-2">
            {CHROME_FLAGS.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
