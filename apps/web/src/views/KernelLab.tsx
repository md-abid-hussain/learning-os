import { useState } from "react";
import { KernelError, type CloudNeed, type Trace } from "@learning-os/kernel";
import { getKernel, refreshQueue, useRuntime } from "../ai/runtime";

const WHERE: Record<Trace["target"], { className: string; label: string }> = {
  device: { className: "chip chip-device", label: "On this device" },
  cloud: { className: "chip chip-cloud", label: "Cloud" },
};

const REJECT_COPY: Record<string, string> = {
  NEEDS_LOCAL_MODEL: "This needs the on-device model, which isn't ready on this device yet.",
  TOO_LARGE_FOR_DEVICE: "This is too long for the on-device model and isn't allowed to leave the device.",
  CLOUD_LIMIT_REACHED: "Your workspace has used its cloud allowance. On-device tutoring still works.",
  OFFLINE: "You're offline and this can't wait in the queue.",
  NEEDS_CLOUD_BUT_DEVICE_ONLY: "This needs the cloud, but your workspace keeps this content on the device.",
};

type Mode = "auto" | "device-only" | "cloud";

/** Wave 1 check: one prompt through the Kernel, on-device or in the cloud, with its trace. */
export function KernelLab() {
  const runtime = useRuntime();
  const [prompt, setPrompt] = useState("Explain osmosis in two sentences.");
  const [mode, setMode] = useState<Mode>("auto");
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [last, setLast] = useState<Trace | null>(null);

  async function run() {
    const kernel = getKernel();
    if (!kernel) return;
    setBusy(true);
    setAnswer("");
    setMessage(null);
    setLast(null);
    try {
      const needs: CloudNeed[] | undefined = mode === "cloud" ? ["long-output"] : undefined;
      const result = await kernel.run(
        { kind: "probe", parts: [{ type: "text", text: prompt }], privacy: mode === "device-only" ? "device-only" : "any", needs },
        (chunk) => setAnswer((text) => text + chunk),
      );
      if (result.status === "queued") {
        setMessage("You're offline. This will run when you're back online.");
        await refreshQueue();
      } else {
        setAnswer(result.text);
        setLast(result.trace);
      }
    } catch (error) {
      setMessage(
        error instanceof KernelError
          ? (REJECT_COPY[error.code] ?? "That can't run right now.")
          : `That didn't work: ${error instanceof Error ? error.message : "unknown error"}`,
      );
    } finally {
      setBusy(false);
    }
  }

  const planned = getKernel()?.plan({
    kind: "probe",
    parts: [{ type: "text", text: prompt }],
    privacy: mode === "device-only" ? "device-only" : "any",
    needs: mode === "cloud" ? ["long-output"] : undefined,
  });

  return (
    <div className="stack">
      <div>
        <h1>Kernel lab</h1>
        <p className="muted">Send one prompt through the scheduler and see where it ran and why.</p>
      </div>

      <div className="card stack">
        <label htmlFor="lab-prompt"><strong>Prompt</strong></label>
        <textarea id="lab-prompt" className="prompt" value={prompt} onChange={(e) => setPrompt(e.target.value)} />
        <fieldset className="row" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="muted" style={{ padding: 0, marginBottom: 6 }}>Routing</legend>
          {(["auto", "device-only", "cloud"] as Mode[]).map((value) => (
            <label key={value} className="row" style={{ gap: 6 }}>
              <input type="radio" name="lab-mode" checked={mode === value} onChange={() => setMode(value)} />
              {value === "auto" ? "Let the Kernel decide" : value === "device-only" ? "Keep on this device" : "Force the cloud"}
            </label>
          ))}
        </fieldset>
        <div className="row">
          <button type="button" className="btn btn-primary" onClick={run} disabled={busy || !prompt.trim()}>
            {busy ? "Running…" : "Run"}
          </button>
          {planned && (
            <span className="mono muted">
              plan: {planned.action === "run" ? `${planned.target} · ${planned.mode} · ${planned.reason}` : `${planned.action} · ${planned.reason}`}
            </span>
          )}
        </div>
      </div>

      <div className="card stack" aria-live="polite" aria-busy={busy}>
        <div className="row">
          <h2>Answer</h2>
          {last && <span className={WHERE[last.target].className} role="status">{WHERE[last.target].label}</span>}
          {last?.fellBack && <span className="chip">switched from {last.plannedTarget}</span>}
        </div>
        {busy && !answer && <p className="muted">{planned?.action === "run" && planned.target === "device" ? "Thinking on this device…" : "Asking the cloud…"}</p>}
        {message && <p className="notice">{message}</p>}
        <p className="answer">{answer}</p>
        {last && (
          <p className="mono muted">
            {last.mode} · {last.reason} · first word {last.firstChunkMs ?? "n/a"} ms · total {last.latencyMs} ms · ~{last.inTokensEst} in / ~{last.outTokensEst} out tokens
          </p>
        )}
      </div>

      <div className="card stack">
        <h2>Recent traces</h2>
        {runtime.traces.length === 0 ? (
          <p className="muted">Nothing has run yet. Each run adds a row showing where it ran, why, and how long it took.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Ran on</th><th>Mode</th><th>Reason</th><th>First word</th><th>Total</th><th>Tokens out</th></tr></thead>
              <tbody>
                {runtime.traces.map((t) => (
                  <tr key={t.taskId}>
                    <td><span className={WHERE[t.target].className}>{WHERE[t.target].label}</span></td>
                    <td className="mono">{t.mode}</td>
                    <td className="mono">{t.reason}</td>
                    <td className="mono">{t.firstChunkMs ?? "n/a"} ms</td>
                    <td className="mono">{t.latencyMs} ms</td>
                    <td className="mono">~{t.outTokensEst}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
