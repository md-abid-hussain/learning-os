import type { Task, Trace } from "@learning-os/kernel";
import { useRef, useState } from "react";
import { friendlyError } from "@/jobs/labels";
import { ShimmerLines } from "@/components/fx";
import { Button } from "@/components/ui/button";
import { ResultChip } from "@/features/route";
import { formatMs, reasonSentence } from "@/features/route/model";
import { getRuntimeState, runTask, runUnmetered } from "@/kernel/runtime";
import { cn } from "@/lib/utils";

type Arm = "device" | "cloud";
interface ArmState {
  status: "idle" | "running" | "done" | "skipped" | "failed";
  text: string;
  trace?: Trace;
  note?: string;
}
const IDLE: ArmState = { status: "idle", text: "" };

/** The same prompt, once with `device-only` (never leaves this device) and once forced to the cloud, with the Kernel's own timings. */
function taskFor(arm: Arm, prompt: string, signal: AbortSignal): Task {
  return {
    kind: "probe",
    urgency: "interactive",
    signal,
    parts: [{ type: "text", text: prompt }],
    queueIfOffline: false,
    ...(arm === "device" ? { privacy: "device-only" as const } : { needs: ["learner-chose-cloud" as const] }),
  };
}

const tokensPerSecond = (t: Trace): string => (t.firstChunkMs === null || t.latencyMs <= t.firstChunkMs ? "n/a" : (t.outTokensEst / ((t.latencyMs - t.firstChunkMs) / 1000)).toFixed(1));

/**
 * Kernel lab: send one prompt both ways and see where each ran and how fast. Not counted in the usage totals (a lab run is a
 * measurement, not the learner's own work).
 */
export function Compare() {
  const [prompt, setPrompt] = useState("Explain osmosis in two sentences.");
  const [arms, setArms] = useState<Record<Arm, ArmState>>({ device: IDLE, cloud: IDLE });
  const abort = useRef<AbortController | null>(null);
  const running = arms.device.status === "running" || arms.cloud.status === "running";

  const set = (arm: Arm, patch: Partial<ArmState> | ((s: ArmState) => ArmState)) => setArms((a) => ({ ...a, [arm]: typeof patch === "function" ? patch(a[arm]) : { ...a[arm], ...patch } }));

  const go = async () => {
    const controller = new AbortController();
    abort.current = controller;
    setArms({ device: IDLE, cloud: IDLE });
    for (const arm of ["device", "cloud"] as const) {
      if (arm === "device" && getRuntimeState().device !== "ready") {
        set(arm, { status: "skipped", note: "No on-device model is ready here, so this arm did not run." });
        continue;
      }
      set(arm, { status: "running", text: "" });
      try {
        const result = await runUnmetered(() => runTask(taskFor(arm, prompt, controller.signal), (chunk) => set(arm, (s) => ({ ...s, text: s.text + chunk }))));
        if (result.status === "done") set(arm, { status: "done", text: result.text, trace: result.trace });
        else set(arm, { status: "failed", note: "Waiting for a connection." });
      } catch (e) {
        set(arm, { status: controller.signal.aborted ? "skipped" : "failed", note: controller.signal.aborted ? "Stopped." : e instanceof Error ? friendlyError(e.message) : "That did not run." });
      }
    }
  };

  const done = (["device", "cloud"] as const).map((a) => arms[a]).filter((s) => s.trace);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <label htmlFor="lab-prompt" className="text-small text-ink-2">
          Prompt
        </label>
        <textarea id="lab-prompt" value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={3} className="resize-y rounded-card border border-line bg-surface p-4 text-body" />
        <div className="flex gap-3">
          <Button onClick={() => void go()} disabled={running || !prompt.trim()}>
            Run both ways
          </Button>
          {running && (
            <Button variant="outline" onClick={() => abort.current?.abort()}>
              Stop
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-4 min-[900px]:grid-cols-2">
        {(["device", "cloud"] as const).map((arm) => {
          const s = arms[arm];
          return (
            <section key={arm} aria-label={arm === "device" ? "On this device" : "In the cloud"} className={cn("flex flex-col gap-3 rounded-card border p-5", arm === "device" ? "border-device/40" : "border-cloud/40")}>
              <h2 className={cn("text-small font-medium uppercase tracking-wide", arm === "device" ? "text-device" : "text-cloud")}>{arm === "device" ? "On this device" : "In the cloud"}</h2>
              {s.status === "idle" && <p className="text-ink-2">Nothing run yet.</p>}
              {s.status === "running" && !s.text && <ShimmerLines lines={3} />}
              {s.text && <p className="whitespace-pre-wrap text-body leading-7">{s.text}</p>}
              {s.note && <p className="text-small text-ink-2">{s.note}</p>}
              {s.trace && (
                <div className="flex flex-col gap-2">
                  <ResultChip trace={s.trace} className="self-start" />
                  <p className="text-small text-ink-2">{reasonSentence(s.trace)}</p>
                </div>
              )}
            </section>
          );
        })}
      </div>

      {done.length > 0 && (
        <div tabIndex={0} role="region" aria-label="Timings" className="overflow-x-auto rounded-card border border-line">
          <table className="w-full min-w-[480px] text-left text-small">
            <thead>
              <tr className="bg-surface-2">
                <th className="px-4 py-2.5 font-medium">Ran</th>
                <th className="px-4 py-2.5 font-medium">First word</th>
                <th className="px-4 py-2.5 font-medium">Whole answer</th>
                <th className="px-4 py-2.5 font-medium">Tokens per second</th>
                <th className="px-4 py-2.5 font-medium">Tokens (est.)</th>
              </tr>
            </thead>
            <tbody>
              {(["device", "cloud"] as const).flatMap((a) => (arms[a].trace ? [[a, arms[a].trace!] as const] : [])).map(([a, t]) => (
                <tr key={a} className="border-t border-line">
                  <td className="px-4 py-2.5">{t.target === "device" ? "This device" : "Cloud"}</td>
                  <td className="px-4 py-2.5 font-mono text-mono">{t.firstChunkMs === null ? "n/a" : formatMs(t.firstChunkMs)}</td>
                  <td className="px-4 py-2.5 font-mono text-mono">{formatMs(t.latencyMs)}</td>
                  <td className="px-4 py-2.5 font-mono text-mono">{tokensPerSecond(t)}</td>
                  <td className="px-4 py-2.5 font-mono text-mono">
                    {t.inTokensEst} in, {t.outTokensEst} out
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
