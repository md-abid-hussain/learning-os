import { useCallback, useEffect, useRef, useState } from "react";
import { KernelError, type GroundingSource, type GroundingSupport, type RejectCode, type RunTarget, type Task, type Trace } from "@learning-os/kernel";
import { isFallback } from "./fallbackNote";
import { getKernel, runTask } from "./runtime";

export type StreamStatus = "idle" | "preparing" | "streaming" | "done" | "interrupted" | "failed" | "queued";

export interface KernelRunState {
  status: StreamStatus;
  text: string;
  /** Where the Kernel plans to run the task: used for the "Thinking on this device…" or "Asking the cloud…" label. */
  plannedTarget: RunTarget;
  /** True when the cloud did not answer and the device is answering instead. */
  fellBack?: boolean;
  trace: Trace | null;
  /** Why a run was refused, when it was. */
  rejected: RejectCode | null;
  jobId: string | null;
  /** The web pages a grounded (search) answer rests on, and which stretches of the text each backs. */
  sources: GroundingSource[];
  supports: GroundingSupport[];
  /** Google's Search suggestions HTML, when the answer was grounded. */
  searchEntryPoint?: string;
}

const IDLE: KernelRunState = { status: "idle", text: "", plannedTarget: "cloud", trace: null, rejected: null, jobId: null, sources: [], supports: [] };

/**
 * Runs one task through the Kernel and exposes its streaming state to StreamText. Every model call in the
 * app goes through `kernel.run`; this hook never touches Firebase AI Logic or the browser's model API.
 */
export function useKernelRun() {
  const [state, setState] = useState<KernelRunState>(IDLE);
  const controller = useRef<AbortController | null>(null);

  const stop = useCallback(() => controller.current?.abort(), []);
  const reset = useCallback(() => {
    controller.current?.abort();
    controller.current = null;
    setState(IDLE);
  }, []);
  useEffect(() => () => controller.current?.abort(), []);

  const run = useCallback(async (task: Task) => {
    const kernel = getKernel();
    if (!kernel) return;
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;

    const decision = kernel.plan(task);
    const plannedTarget: RunTarget = decision.action === "run" ? decision.target : "cloud";
    setState({ ...IDLE, status: "preparing", plannedTarget });

    // Only the latest run may touch state: an aborted earlier run finishing late must not overwrite a newer one.
    const current = () => controller.current === abort;
    try {
      const withSignal: Task = {
        ...task,
        signal: abort.signal,
        onWait: (wait) => {
          if (current() && isFallback(wait)) setState((previous) => ({ ...previous, plannedTarget: "device", fellBack: true }));
          task.onWait?.(wait);
        },
      };
      const result = await runTask(withSignal, (chunk) => {
        if (current()) setState((previous) => ({ ...previous, status: "streaming", text: previous.text + chunk }));
      });
      if (!current()) return;
      if (result.status === "queued") {
        setState({ ...IDLE, status: "queued", plannedTarget, jobId: result.jobId });
      } else {
        setState({
          ...IDLE,
          status: "done",
          plannedTarget,
          text: result.text,
          trace: result.trace,
          sources: result.groundingSources ?? [],
          supports: result.groundingSupports ?? [],
          searchEntryPoint: result.searchEntryPoint,
        });
      }
    } catch (error) {
      if (!current()) return;
      if (abort.signal.aborted) {
        setState((previous) => ({ ...previous, status: "interrupted" }));
      } else if (error instanceof KernelError) {
        setState({ ...IDLE, status: "failed", plannedTarget, rejected: error.code });
      } else {
        setState((previous) => ({ ...previous, status: "failed" }));
      }
    }
  }, []);

  return { state, run, stop, reset };
}
