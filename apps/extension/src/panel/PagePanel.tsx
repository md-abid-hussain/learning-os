import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { plainError } from "./plainError";
import Markdown from "react-markdown";
import { KernelError, type DoneResult } from "@learning-os/kernel";
import { INBOX_KEY, loadInbox } from "../capture/inbox";
import { SummaryOfflineError, routeLabel, summarizePage, type PageSummary } from "../capture/summary";
import { askTask, excerptOf, indexPage, labelPassages, passagesOf, readCitations, retrieve, snippetOf, type Answered, type Sent } from "../capture/pageAsk";
import { samePage } from "../capture/address";
import { activeTab, CAPTURE_MESSAGES, captureTab, CaptureError, isNewSite, jumpToPassage } from "../capture/tab";
import type { Capture } from "../capture/types";
import { getKernel, refreshDevice, withPrivacy, type DeviceStatus } from "../runtime";
import { TOOLBAR_KEY } from "../toolbar";
import { DeviceNote, GetModel, SAFE_MARKDOWN, WEB_APP, Where } from "./shared";

/** The address the app opens for one capture. The app pulls the page text from the extension; nothing travels in the address but the id. */
export const continueUrl = (id: string) => `${WEB_APP.replace(/\/$/, "")}/capture/${encodeURIComponent(id)}`;

const sameAddress = samePage;

/** The capture for the page in the active tab, kept up to date as the learner changes tab or page. */
function useCurrent(focusId: string | null) {
  const [captures, setCaptures] = useState<Capture[]>([]);
  const [tab, setTab] = useState<chrome.tabs.Tab | undefined>();

  useEffect(() => {
    const refreshTab = () => void activeTab().then(setTab);
    const refreshInbox = () => void loadInbox().then(setCaptures);
    refreshTab();
    refreshInbox();
    const onStorage = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === "local" && changes[INBOX_KEY]) refreshInbox();
      // A click on the toolbar button gives the extension the tab: its address and title can be read now.
      if (area === "session" && changes[TOOLBAR_KEY]) refreshTab();
    };
    chrome.storage.onChanged.addListener(onStorage);
    chrome.tabs.onActivated.addListener(refreshTab);
    chrome.tabs.onUpdated.addListener(refreshTab);
    chrome.windows.onFocusChanged.addListener(refreshTab);
    return () => {
      chrome.storage.onChanged.removeListener(onStorage);
      chrome.tabs.onActivated.removeListener(refreshTab);
      chrome.tabs.onUpdated.removeListener(refreshTab);
      chrome.windows.onFocusChanged.removeListener(refreshTab);
    };
  }, []);

  const capture = useMemo(() => (focusId ? captures.find((c) => c.id === focusId) : captures.find((c) => sameAddress(tab?.url, c.url))) ?? null, [captures, focusId, tab?.url]);
  return { capture, tab };
}

export function PagePanel({ device, onDevice, focusId, onClearFocus }: { device: DeviceStatus; onDevice: (d: DeviceStatus) => void; focusId: string | null; onClearFocus: () => void }) {
  const { capture, tab } = useCurrent(focusId);
  return capture ? (
    <CapturedPage key={capture.id} capture={capture} tab={tab} device={device} onDevice={onDevice} onRecapture={onClearFocus} />
  ) : (
    <CaptureCard tab={tab} device={device} onClearFocus={onClearFocus} />
  );
}

function CaptureCard({ tab, device, onClearFocus }: { tab: chrome.tabs.Tab | undefined; device: DeviceStatus; onClearFocus: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fresh, setFresh] = useState(false);
  useEffect(() => {
    if (tab?.url) void isNewSite(tab.url).then(setFresh);
  }, [tab?.url]);

  const go = async () => {
    if (!tab) return;
    setBusy(true);
    setError(null);
    try {
      onClearFocus();
      // Asked again now: the tab the panel last saw may be from before the toolbar click that let the extension read it.
      await captureTab((await activeTab()) ?? tab);
    } catch (e) {
      setError(e instanceof CaptureError ? CAPTURE_MESSAGES[e.reason] : "The page could not be read.");
    }
    setBusy(false);
  };

  return (
    <section className="card">
      <strong>{tab?.title || "Capture this page"}</strong>
      <p className="small muted">{tab?.title ? "" : "Open a web page, then capture it. "}The extension reads the page only when you press the button, and keeps the text on this device.</p>
      <div className="row">
        <button className="primary" disabled={busy || !tab} onClick={() => void go()}>
          {busy ? "Reading…" : "Capture this page"}
        </button>
      </div>
      {/* Below the button, so the note arriving a moment later never moves what the learner is about to press. */}
      {fresh && tab?.url && <p className="note">First time on {new URL(tab.url).hostname}: the page text is read here and stays in this browser unless you continue in the app.</p>}
      {error && (
        <p role="alert" className="small error">
          {error}
        </p>
      )}
      <DeviceNote device={device} />
    </section>
  );
}

type Run =
  | { state: "idle" }
  | { state: "working"; text: string; note: string }
  | { state: "done"; trace: DoneResult["trace"]; answered: Answered }
  | { state: "nothing" }
  | { state: "needs-app" }
  | { state: "error"; message: string };

function CapturedPage({ capture, tab, device, onDevice, onRecapture }: { capture: Capture; tab: chrome.tabs.Tab | undefined; device: DeviceStatus; onDevice: (d: DeviceStatus) => void; onRecapture: () => void }) {
  const passages = useMemo(() => passagesOf(capture), [capture]);
  const index = useMemo(() => indexPage(passages), [passages]);
  const [query, setQuery] = useState("");
  const [question, setQuestion] = useState("");
  const [run, setRun] = useState<Run>({ state: "idle" });
  const [jump, setJump] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const onPage = sameAddress(tab?.url, capture.url);

  useEffect(() => () => abort.current?.abort(), []);

  const hits = useMemo(() => (query.trim() ? index.search(query, 5) : []), [index, query]);

  const jumpNote = useRef<HTMLParagraphElement>(null);
  const show = useCallback(
    async (passage: { text: string }) => {
      // Where the learner was: the citation or result they pressed. The page scrolls in the tab, but the panel keeps their place.
      const from = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const result = await jumpToPassage(capture, snippetOf(passage));
      setJump(
        result === "shown"
          ? "Shown on the page."
          : result === "wrong-tab"
            ? "Open that page in this tab to jump to the passage."
            : result === "no-permission"
              ? "Click the toolbar button on the page to let the extension scroll it, then try again."
              : "That passage is not on the page now. The page may have changed since you captured it: capture it again.",
      );
      setTimeout(() => {
        // Shown: back on the button pressed (a re-render may have dropped focus), so the next citation is one Tab away.
        // Not shown: on the line that says why, so it is read out and the learner knows what to do.
        if (result === "shown") {
          if (from?.isConnected && document.activeElement !== from) from.focus();
        } else jumpNote.current?.focus();
      }, 0);
    },
    [capture],
  );

  const ask = useCallback(async () => {
    const q = question.trim();
    if (!q) return;
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    const kernel = getKernel();
    if (!kernel) return setRun({ state: "error", message: "The extension has no Firebase configuration built in. See apps/extension/README.md." });
    setRun({ state: "working", text: "", note: "Finding passages…" });
    try {
      onDevice(await refreshDevice());
      const found = await retrieve(index, kernel, q, controller.signal);
      if (found.length === 0) return setRun({ state: "nothing" });
      const sent: Sent[] = labelPassages(found, new Map([[found[0]!.sourceId, { id: found[0]!.sourceId, title: capture.title }]]));
      setRun({ state: "working", text: "", note: "Answering on this device…" });
      // The page stays on the device: this never asks for the cloud. If the device cannot answer, the app takes over.
      const task = { ...withPrivacy(askTask(q, sent), false), signal: controller.signal };
      const result = await kernel.run(task, (piece) => setRun((r) => (r.state === "working" ? { ...r, text: r.text + piece } : r)));
      if (result.status === "queued") return setRun({ state: "error", message: "You're offline, so this is waiting. Try again when you're back online." });
      setRun({ state: "done", trace: result.trace, answered: readCitations(result.text, sent) });
    } catch (error) {
      if (controller.signal.aborted) return;
      const code = error instanceof KernelError ? error.code : "";
      if (code === "NEEDS_CLOUD_BUT_DEVICE_ONLY" || code === "NEEDS_LOCAL_MODEL") return setRun({ state: "needs-app" });
      setRun({ state: "error", message: plainError(error) });
    }
  }, [question, index, capture.title, onDevice]);

  return (
    <div className="stack">
      <section className="card">
        <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
          <div>
            <strong>{capture.title}</strong>
            <p className="small muted" style={{ margin: 0 }}>
              {passages.length} passages · captured {new Date(capture.capturedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · stays on this device
            </p>
          </div>
        </div>
        <div className="row">
          <a className="linkbutton primary" href={continueUrl(capture.id)} target="_blank" rel="noreferrer">
            Continue in the app
          </a>
          {onPage && (
            <button
              onClick={() => {
                onRecapture();
                if (tab) void captureTab(tab).catch(() => undefined);
              }}
            >
              Capture again
            </button>
          )}
        </div>
      </section>

      <Summary passages={passages} device={device} onDevice={onDevice} />

      <section className="card">
        <label className="small muted" htmlFor="page-search">
          Search this page
        </label>
        <input id="page-search" type="search" value={query} placeholder="Find a word or idea" onChange={(e) => setQuery(e.target.value)} />
        {query.trim() && hits.length === 0 && <p className="small muted">Nothing on this page matches.</p>}
        {hits.length > 0 && (
          <ul className="list" aria-label="Search results">
            {hits.map((h) => (
              <li key={h.passage.id}>
                <button className="hit" onClick={() => void show(h.passage)}>
                  <span>{excerptOf(h.passage, query)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card" aria-live="polite">
        <label className="small muted" htmlFor="page-ask">
          Ask about this page
        </label>
        <div className="row" style={{ flexWrap: "nowrap" }}>
          <input
            id="page-ask"
            type="text"
            value={question}
            placeholder="What does it say about…"
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void ask();
            }}
          />
          <button className="primary" disabled={!question.trim() || run.state === "working"} onClick={() => void ask()}>
            Ask
          </button>
        </div>
        {run.state === "working" &&
          (run.text ? (
            <div className="answer">
              <Markdown {...SAFE_MARKDOWN}>{run.text}</Markdown>
            </div>
          ) : (
            <p className="status">{run.note}</p>
          ))}
        {run.state === "nothing" && <p className="small muted">Nothing on this page matches that question, so no model was asked.</p>}
        {run.state === "error" && (
          <p role="alert" className="error">
            {run.message}
          </p>
        )}
        {run.state === "needs-app" && (
          <>
            <p className="small muted">
              {device === "ready" ? "The on-device model could not answer this." : device === "downloadable" || device === "downloading" ? "This browser has not got the on-device model yet." : "This browser can't run the on-device model."} The page text stays here. The app can use the cloud for it once you continue there.
            </p>
            {(device === "downloadable" || device === "downloading") && <GetModel onDone={() => void ask()} />}
            <div className="row">
              <a className="linkbutton primary" href={continueUrl(capture.id)} target="_blank" rel="noreferrer">
                Continue in the app
              </a>
            </div>
          </>
        )}
        {run.state === "done" && (
          <>
            <div className="row" style={{ justifyContent: "space-between" }}>
              <strong>Answer</strong>
              <Where trace={run.trace} />
            </div>
            <div className="answer">
              <Markdown {...SAFE_MARKDOWN}>{run.answered.text}</Markdown>
            </div>
            {run.answered.partlyUnverified && <p className="small muted">Some of this is not tied to a passage. Check it against the page.</p>}
            {run.answered.citations.length > 0 && (
              <div className="cites" aria-label="Where this comes from">
                {run.answered.citations.map((c) => {
                  const passage = passages.find((p) => p.id === c.passageId);
                  return passage ? (
                    <button key={c.passageId} className="cite" onClick={() => void show(passage)} aria-label={`Jump to the passage cited as ${c.label}`}>
                      <b>{c.label}</b> {excerptOf(passage, question, 110)}
                    </button>
                  ) : null;
                })}
              </div>
            )}
          </>
        )}
        {jump && (
          <p ref={jumpNote} tabIndex={-1} role="status" className="small muted">
            {jump}
          </p>
        )}
        <DeviceNote device={device} />
      </section>
    </div>
  );
}

type SummaryRun =
  | { state: "idle" }
  | { state: "working"; note: string }
  | { state: "done"; summary: PageSummary }
  | { state: "needs-cloud" }
  | { state: "error"; message: string };

/** "Summarize this page": on this device, or in the cloud only when the learner presses "Use the cloud for this". */
function Summary({ passages, device, onDevice }: { passages: readonly { text: string }[]; device: DeviceStatus; onDevice: (d: DeviceStatus) => void }) {
  const [run, setRun] = useState<SummaryRun>({ state: "idle" });
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const start = async (cloud: boolean) => {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    const kernel = getKernel();
    if (!kernel) return setRun({ state: "error", message: "The extension has no Firebase configuration built in. See apps/extension/README.md." });
    const where = cloud ? "in the cloud" : "on this device";
    setRun({ state: "working", note: `Summarizing ${where}…` });
    try {
      onDevice(await refreshDevice());
      const summary = await summarizePage(kernel, passages, {
        cloud,
        signal: controller.signal,
        onStep: (s) => setRun({ state: "working", note: s.of === 1 ? (s.combining ? `Putting the parts together ${where}…` : `Summarizing ${where}…`) : `Summarizing part ${s.done + 1} of ${s.of} ${where}…` }),
      });
      setRun({ state: "done", summary });
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof SummaryOfflineError) return setRun({ state: "error", message: error.message });
      const code = error instanceof KernelError ? error.code : "";
      if (!cloud && (code === "NEEDS_CLOUD_BUT_DEVICE_ONLY" || code === "NEEDS_LOCAL_MODEL")) return setRun({ state: "needs-cloud" });
      setRun({ state: "error", message: plainError(error) });
    }
  };

  return (
    <section className="card" aria-live="polite">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <strong>Summary</strong>
        {run.state === "done" && <span className="chip">{routeLabel(run.summary)}</span>}
      </div>
      {run.state === "idle" && (
        <div className="row">
          <button className="primary" onClick={() => void start(false)}>
            Summarize this page
          </button>
        </div>
      )}
      {run.state === "working" && <p className="status">{run.note}</p>}
      {run.state === "done" && (
        <>
          <div className="answer">
            <Markdown {...SAFE_MARKDOWN}>{run.summary.text}</Markdown>
          </div>
          <div className="row">
            <button onClick={() => void start(run.summary.target === "cloud")}>Summarize again</button>
          </div>
        </>
      )}
      {run.state === "needs-cloud" && (
        <>
          <p className="small muted">
            {device === "ready" ? "The on-device model could not summarize this page." : device === "downloadable" || device === "downloading" ? "This browser has not got the on-device model yet." : "This browser can't run the on-device model."} The cloud can do it, and the page text would be sent to Google Gemini through Firebase AI Logic.
          </p>
          {(device === "downloadable" || device === "downloading") && <GetModel onDone={() => void start(false)} />}
          <div className="row">
            <button className="primary" onClick={() => void start(true)}>
              Use the cloud for this
            </button>
          </div>
        </>
      )}
      {run.state === "error" && (
        <>
          <p role="alert" className="error">
            {run.message}
          </p>
          <div className="row">
            <button onClick={() => void start(false)}>Try again</button>
          </div>
        </>
      )}
    </section>
  );
}
