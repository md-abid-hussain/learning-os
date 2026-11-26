import { ChevronDown } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { formatMs } from "@/features/route/model";
import { getRuntimeState, runUnmetered, trackedKernel } from "@/kernel/runtime";
import { GradingMeasure } from "./GradingMeasure";
import { labStore, runLab, summarize, type LabProgress, type LabResult, type Timing } from "../lib/hybridLab";
import { displayLocale } from "@/lib/locale";

const ms = (v: number | null) => (v === null ? "n/a" : formatMs(v));
const pct = (v: number | null) => (v === null ? "n/a" : `${Math.round(v * 100)}%`);

function Row({ label, device, cloud }: { label: string; device: React.ReactNode; cloud: React.ReactNode }) {
  return (
    <tr className="border-t border-line">
      <th scope="row" className="px-4 py-2.5 text-left font-normal text-ink-2">
        {label}
      </th>
      <td className="px-4 py-2.5 font-mono text-mono">{device}</td>
      <td className="px-4 py-2.5 font-mono text-mono">{cloud}</td>
    </tr>
  );
}

const timing = (t: Timing) => (t.runs === 0 ? "not run" : `${ms(t.firstWordMs)} first word · ${ms(t.totalMs)} whole`);

/**
 * Hybrid Lab: a fixed set of grading, explanation, hint and search tasks run on the device and in the cloud, one after the
 * other, with the same inputs. It shows where the device is as good as the cloud, how much faster or slower it is, and
 * which tasks could not run (and why). Not counted in the usage totals. The result is kept on this device.
 */
export function Benchmark() {
  const [result, setResult] = useState<LabResult | null>(() => labStore.load());
  const [progress, setProgress] = useState<LabProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const running = progress !== null;

  const run = async () => {
    const kernel = trackedKernel();
    if (!kernel) return setError("AI is not set up in this build.");
    setError(null);
    const controller = new AbortController();
    abort.current = controller;
    setProgress({ done: 0, total: 1, label: "starting" });
    try {
      const rt = getRuntimeState();
      const next = await runLab(kernel, { env: { online: rt.online, deviceReady: rt.device === "ready" }, signal: controller.signal, onProgress: setProgress, wrap: runUnmetered });
      labStore.save(next);
      setResult(next);
    } catch {
      setError("The run stopped before it finished.");
    } finally {
      setProgress(null);
    }
  };

  const s = result ? summarize(result) : null;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex max-w-[720px] flex-col gap-3">
        <p className="text-body text-ink-2">The same tasks on the device and in the cloud. Where the device cannot run one, it says why. Takes a few minutes and uses the cloud.</p>
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={() => void run()} disabled={running}>
            {running ? "Running…" : result ? "Run again" : "Run the benchmark"}
          </Button>
          {running && (
            <Button variant="outline" onClick={() => abort.current?.abort()}>
              Stop
            </Button>
          )}
          {result && !running && (
            <Button
              variant="ghost"
              onClick={() => {
                labStore.clear();
                setResult(null);
              }}
            >
              Clear result
            </Button>
          )}
        </div>
        {progress && (
          <div aria-live="polite" className="flex flex-col gap-1.5">
            <div className="h-1.5 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuenow={progress.done} aria-valuemax={progress.total} aria-label="Benchmark progress">
              <div className="h-full rounded-full bg-ink transition-[width]" style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }} />
            </div>
            <p className="text-small text-ink-2">
              {progress.label} ({progress.done} of {progress.total})
            </p>
          </div>
        )}
        {error && <p role="alert" className="text-small text-danger">{error}</p>}
      </div>

      {s && result && (
        <>
          <p className="text-small text-ink-2">
            Last run {new Date(result.finishedAt).toLocaleString(displayLocale())}. The device completed {s.deviceShare.completed} of {s.deviceShare.attempted} tasks it was given ({pct(s.deviceShare.share)}).
          </p>
          <div tabIndex={0} role="region" aria-label="Benchmark results" className="overflow-x-auto rounded-card border border-line">
            <table className="w-full min-w-[560px] text-left text-small">
              <thead>
                <tr className="bg-surface-2">
                  <th className="px-4 py-2.5 font-medium">Task</th>
                  <th className="px-4 py-2.5 font-medium text-device">On this device</th>
                  <th className="px-4 py-2.5 font-medium text-cloud">In the cloud</th>
                </tr>
              </thead>
              <tbody>
                <Row label={`Marking ${s.grading.items} answers`} device={timing(s.grading.device)} cloud={timing(s.grading.cloud)} />
                <Row label="Marks within one of a person's" device={`${s.grading.deviceNearReference.within} of ${s.grading.deviceNearReference.of}`} cloud={`${s.grading.cloudNearReference.within} of ${s.grading.cloudNearReference.of}`} />
                <Row label="Device and cloud agree" device={s.grading.compared === 0 ? "n/a" : `${s.grading.agreeing} of ${s.grading.compared} (${pct(s.grading.agreement)})`} cloud="" />
                <Row label="Explanations" device={timing(s.explain.device)} cloud={timing(s.explain.cloud)} />
                <Row label="Hints that gave the answer away" device={`${s.hints.device.revealing} of ${s.hints.device.of}`} cloud={`${s.hints.cloud.revealing} of ${s.hints.cloud.of}`} />
                <Row label="Search: right passage first" device={s.search.device.of === 0 ? "not run" : `${s.search.device.top1} of ${s.search.device.of}`} cloud={s.search.cloud.of === 0 ? "not run" : `${s.search.cloud.top1} of ${s.search.cloud.of}`} />
                <Row label="Search without any model (BM25)" device={`${s.search.bm25.top1} of ${s.search.bm25.of} first`} cloud="" />
              </tbody>
            </table>
          </div>
          {s.notRun.length > 0 && (
            <section className="flex flex-col gap-2 rounded-card border border-dashed border-line p-5">
              <h3 className="text-small font-medium uppercase tracking-wide text-ink-2">What did not run</h3>
              <ul className="flex flex-col gap-1.5 text-body">
                {s.notRun.map((n, i) => (
                  <li key={i}>
                    {n.arm === "device" ? "On the device" : "In the cloud"}, {n.what} ({n.count}): {n.why}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
      <details className="group max-w-[720px] rounded-card border border-line bg-surface">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between px-4 text-small font-medium [&::-webkit-details-marker]:hidden">
          Grading measurement
          <ChevronDown aria-hidden className="size-4 text-ink-2 transition-transform group-open:rotate-180" />
        </summary>
        <div className="border-t border-line p-4">
          <GradingMeasure />
        </div>
      </details>
    </div>
  );
}
