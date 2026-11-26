import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { getRuntimeState, runUnmetered, trackedKernel } from "@/kernel/runtime";
import { DEFAULT_RUNS, renderMeasurementMarkdown, runGradingMeasurement, type GradingMeasurement } from "../lib/gradingMeasure";
import type { LabProgress } from "../lib/hybridLab";

/**
 * The grading measurement: the Hybrid Lab's fixed answers graded 20 times on each arm (device and cloud), with the unusable-output
 * rate, repairs, tokens and first-word time written as a Markdown table to save under `docs/validation/`. Every call goes
 * through the Kernel; it uses the cloud, so it is run on purpose and kept out of the usage totals.
 */
export function GradingMeasure() {
  const [result, setResult] = useState<GradingMeasurement | null>(null);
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
    setProgress({ done: 0, total: DEFAULT_RUNS * 2, label: "starting" });
    try {
      const rt = getRuntimeState();
      setResult(await runGradingMeasurement(kernel, { env: { online: rt.online, deviceReady: rt.device === "ready" }, signal: controller.signal, onProgress: setProgress, wrap: runUnmetered }));
    } catch {
      setError("The run stopped before it finished.");
    } finally {
      setProgress(null);
    }
  };

  const markdown = result ? renderMeasurementMarkdown(result) : null;
  const download = () => {
    if (!markdown || !result) return;
    const url = URL.createObjectURL(new Blob([markdown], { type: "text/markdown" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `grading-measurement-${new Date(result.finishedAt).toISOString().slice(0, 10)}.md`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section aria-labelledby="grading-measure-title" className="flex max-w-[720px] flex-col gap-3 rounded-card border border-line p-5">
      <h3 id="grading-measure-title" className="text-small font-medium uppercase tracking-wide text-ink-2">
        Grading measurement
      </h3>
      <p className="text-body text-ink-2">
        Grades the fixed answers {DEFAULT_RUNS} times on this device and {DEFAULT_RUNS} times in the cloud, and counts failed and repaired runs, tokens and first-word time. It uses the cloud and takes a few minutes. Save the result under docs/validation.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={() => void run()} disabled={running}>
          {running ? "Measuring…" : result ? "Measure again" : "Run the measurement"}
        </Button>
        {running && (
          <Button variant="outline" onClick={() => abort.current?.abort()}>
            Stop
          </Button>
        )}
        {markdown && !running && (
          <Button variant="outline" onClick={download}>
            Download as Markdown
          </Button>
        )}
      </div>
      {progress && (
        <p aria-live="polite" className="text-small text-ink-2">
          {progress.label} ({progress.done} of {progress.total})
        </p>
      )}
      {error && (
        <p role="alert" className="text-small text-danger">
          {error}
        </p>
      )}
      {markdown && (
        <pre tabIndex={0} aria-label="Measurement as Markdown" className="max-h-[360px] overflow-auto rounded-card bg-surface-2 p-3 font-mono text-mono">
          {markdown}
        </pre>
      )}
    </section>
  );
}
