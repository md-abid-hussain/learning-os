import { useState } from "react";
import type { DoneResult } from "@learning-os/kernel";
import { appCheckState, prepareDevice, type DeviceStatus } from "../runtime";

export const WEB_APP = import.meta.env.VITE_WEB_APP_URL || "https://learning-os-ai.web.app";

/** Model output is untrusted: no remote images (a request to a stranger) and no links (a click would navigate the panel). */
export const SAFE_MARKDOWN = { disallowedElements: ["img"], components: { a: ({ children }: { children?: React.ReactNode }) => <>{children}</> } };

/** Gets Chrome's on-device model (a few gigabytes). Needs a click: Chrome only starts the download from one. */
export function GetModel({ onDone }: { onDone?: () => void }) {
  const [progress, setProgress] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const go = async () => {
    setFailed(false);
    setProgress(0);
    try {
      await prepareDevice(setProgress);
      onDone?.();
    } catch {
      setFailed(true);
    }
    setProgress(null);
  };
  return (
    <div className="row" aria-live="polite">
      <button onClick={() => void go()} disabled={progress !== null}>
        {progress === null ? "Get the on-device model" : `Getting it: ${Math.round(progress * 100)}%`}
      </button>
      {failed && <span className="small error">It did not finish. Check your free disk space and try again.</span>}
    </div>
  );
}

export function DeviceNote({ device }: { device: DeviceStatus }) {
  if (device === "ready" || device === "checking") return null;
  return device === "downloadable" || device === "downloading" ? (
    <>
      <p className="small muted">This browser has not got the on-device model yet. It is a few gigabytes, once.</p>
      <GetModel />
    </>
  ) : (
    <p className="small muted">This browser can&apos;t run the on-device model.</p>
  );
}

export function Where({ trace }: { trace: DoneResult["trace"] }) {
  const onDevice = trace.target === "device";
  return (
    <details>
      <summary className="chip" aria-label={`${onDevice ? "On this device" : "In the cloud"}. Show details`}>
        {onDevice ? "On this device" : "In the cloud"}
      </summary>
      <dl className="small muted">
        <dt>Reason</dt>
        <dd>{trace.reason}</dd>
        <dt>First word</dt>
        <dd>{trace.firstChunkMs === null ? "n/a" : `${Math.round(trace.firstChunkMs)} ms`}</dd>
        <dt>Total</dt>
        <dd>{Math.round(trace.latencyMs)} ms</dd>
        <dt>App Check</dt>
        <dd>{appCheckState()}</dd>
      </dl>
    </details>
  );
}
