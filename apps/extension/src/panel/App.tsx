import { useCallback, useEffect, useRef, useState } from "react";
import Markdown from "react-markdown";
import { KernelError, runStructured, type DoneResult } from "@learning-os/kernel";
import { PENDING_KEY, type PendingRequest } from "../request";
import { appCheckState, getKernel, prepareDevice, refreshDevice, withPrivacy, type DeviceStatus } from "../runtime";
import { addSaved, loadSaved, noteBody, saveSaved } from "../saved";
import { explainSelection, quizSelection, QuizSchema, type Quiz } from "../tasks";

const WEB_APP = import.meta.env.VITE_WEB_APP_URL || "https://learning-os-ai.web.app";

type Run =
  | { state: "idle" }
  | { state: "running"; text: string }
  | { state: "done"; trace: DoneResult["trace"]; text?: string; quiz?: Quiz }
  | { state: "needs-cloud" }
  | { state: "error"; message: string };

/** Model output is untrusted: no remote images (a request to a stranger) and no links (a click would navigate the panel). */
const SAFE_MARKDOWN = { disallowedElements: ["img"], components: { a: ({ children }: { children?: React.ReactNode }) => <>{children}</> } };

/** A request older than this was made in an earlier visit; opening the panel from the toolbar must not replay it. */
const FRESH_MS = 2 * 60_000;

const OFFLINE = "You're offline, so this is waiting. Try again when you're back online.";

export function App() {
  const [pending, setPending] = useState<PendingRequest | null>(null);
  const [device, setDevice] = useState<DeviceStatus>("checking");

  useEffect(() => {
    void refreshDevice().then(setDevice);
    void chrome.storage.session.get(PENDING_KEY).then((s) => {
      const found = s[PENDING_KEY] as PendingRequest | undefined;
      setPending(found && Date.now() - found.at < FRESH_MS ? found : null);
    });
    const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === "session" && changes[PENDING_KEY]) setPending((changes[PENDING_KEY].newValue as PendingRequest | undefined) ?? null);
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  }, []);

  return (
    <main>
      <h1>Learning OS</h1>
      {!pending ? (
        <section className="card">
          <strong>Highlight text on the page</strong>
          <p className="small muted">Then right-click it and choose Explain this, Quiz me on this or Save to library.</p>
          <DeviceNote device={device} />
        </section>
      ) : (
        <Passage key={pending.at} pending={pending} device={device} />
      )}
    </main>
  );
}

/** Gets Chrome's on-device model (a few gigabytes). Needs a click: Chrome only starts the download from one. */
function GetModel({ onDone }: { onDone?: () => void }) {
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

function DeviceNote({ device }: { device: DeviceStatus }) {
  if (device === "ready" || device === "checking") return null;
  return device === "downloadable" || device === "downloading" ? (
    <>
      <p className="small muted">This browser has not got the on-device model yet. It is a few gigabytes, once.</p>
      <GetModel />
    </>
  ) : (
    <p className="small muted">This browser can't run the on-device model.</p>
  );
}

function Passage({ pending, device }: { pending: PendingRequest; device: DeviceStatus }) {
  return (
    <>
      <blockquote className="quote">“{pending.text}”</blockquote>
      {pending.action === "save" ? <Save pending={pending} /> : <Ask pending={pending} device={device} />}
    </>
  );
}

function Ask({ pending, device }: { pending: PendingRequest; device: DeviceStatus }) {
  const [run, setRun] = useState<Run>({ state: "idle" });
  const started = useRef(false);

  const start = useCallback(
    async (cloud: boolean) => {
      const kernel = getKernel();
      if (!kernel) return setRun({ state: "error", message: "The extension has no Firebase configuration built in. See apps/extension/README.md." });
      setRun({ state: "running", text: "" });
      try {
        // The device check may still be reading when the panel opens fresh: the Kernel must see the real state, not "checking".
        await refreshDevice();
        if (pending.action === "explain") {
          const task = withPrivacy(explainSelection(pending.text), cloud);
          const result = await kernel.run(task, (piece) => setRun((r) => (r.state === "running" ? { state: "running", text: r.text + piece } : r)));
          if (result.status === "queued") return setRun({ state: "error", message: OFFLINE });
          setRun({ state: "done", trace: result.trace, text: result.text });
        } else {
          const result = await runStructured(kernel, withPrivacy(quizSelection(pending.text), cloud), QuizSchema);
          if (result.status === "queued") return setRun({ state: "error", message: OFFLINE });
          setRun({ state: "done", trace: result.runs[result.runs.length - 1]!.trace, quiz: result.value });
        }
      } catch (error) {
        const code = error instanceof KernelError ? error.code : "";
        if (!cloud && (code === "NEEDS_CLOUD_BUT_DEVICE_ONLY" || code === "NEEDS_LOCAL_MODEL")) return setRun({ state: "needs-cloud" });
        setRun({ state: "error", message: error instanceof Error ? error.message : String(error) });
      }
    },
    [pending],
  );

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void start(false);
  }, [start]);

  const title = pending.action === "explain" ? "Explain this" : "Quiz me";

  if (run.state === "needs-cloud")
    return (
      <section className="card">
        <h2>{title}</h2>
        <p className="small muted">
          {device === "ready" ? "The on-device model could not answer this." : device === "downloadable" || device === "downloading" ? "This browser has not got the on-device model yet." : "This browser can't run the on-device model."} The cloud can do it, and the highlighted text would be sent to Google Gemini through Firebase AI Logic.
        </p>
        {(device === "downloadable" || device === "downloading") && <GetModel />}
        <div className="row">
          <button className="primary" onClick={() => void start(true)}>
            Use the cloud for this
          </button>
        </div>
      </section>
    );
  if (run.state === "error")
    return (
      <p role="alert" className="error">
        {run.message}
      </p>
    );
  return (
    <section className="card" aria-live="polite">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h2>{title}</h2>
        {run.state === "done" && <Where trace={run.trace} />}
      </div>
      {run.state === "running" &&
        (run.text ? (
          <div className="answer">
            <Markdown {...SAFE_MARKDOWN}>{run.text}</Markdown>
          </div>
        ) : (
          <p className="status">{device === "ready" ? "Working on this device…" : "Working…"}</p>
        ))}
      {run.state === "done" && run.text !== undefined && (
        <div className="answer">
          <Markdown {...SAFE_MARKDOWN}>{run.text}</Markdown>
        </div>
      )}
      {run.state === "done" && run.quiz && <QuizView quiz={run.quiz} />}
    </section>
  );
}

function Where({ trace }: { trace: DoneResult["trace"] }) {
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

function QuizView({ quiz }: { quiz: Quiz }) {
  const [picked, setPicked] = useState<Record<number, number>>({});
  return (
    <ol style={{ paddingLeft: 18, margin: 0, display: "flex", flexDirection: "column", gap: 12 }}>
      {quiz.questions.map((q, i) => (
        <li key={i}>
          <strong>{q.question}</strong>
          <div role="group" aria-label={`Choices for question ${i + 1}`} style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 6 }}>
            {q.choices.map((choice, c) => {
              const chosen = picked[i];
              const state = chosen === undefined ? undefined : c === q.answer ? "right" : c === chosen ? "wrong" : undefined;
              return (
                <button key={c} className="choice" data-state={state} disabled={chosen !== undefined} onClick={() => setPicked((p) => ({ ...p, [i]: c }))}>
                  {choice}
                </button>
              );
            })}
          </div>
          {picked[i] !== undefined && (
            <p className="small muted">
              {picked[i] === q.answer ? "Correct. " : `Not quite: the answer is “${q.choices[q.answer]}”. `}
              {q.why}
            </p>
          )}
        </li>
      ))}
    </ol>
  );
}

function Save({ pending }: { pending: PendingRequest }) {
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const body = noteBody(pending);

  useEffect(() => {
    void (async () => {
      const list = await loadSaved();
      await saveSaved(addSaved(list, { id: crypto.randomUUID(), text: pending.text, url: pending.url, title: pending.title, savedAt: pending.at }));
      setSaved(true);
    })();
  }, [pending]);

  const copy = async () => {
    await navigator.clipboard.writeText(body);
    setCopied(true);
  };

  return (
    <section className="card" aria-live="polite">
      <h2>Save to library</h2>
      <p className="small muted">
        {saved ? "Kept in this browser. " : ""}Signing in inside the extension is not built yet, so to add it to your Personal workspace, copy the note and paste it into Notes in the web app.
      </p>
      <div className="row">
        <button className="primary" onClick={() => void copy()}>
          {copied ? "Copied" : "Copy note"}
        </button>
        <button onClick={() => void chrome.tabs.create({ url: WEB_APP })}>Open Learning OS</button>
      </div>
    </section>
  );
}
