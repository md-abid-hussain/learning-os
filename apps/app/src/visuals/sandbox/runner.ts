/**
 * Runs code the learner chose to run, and nothing else. The code goes into a sandboxed iframe (`sandbox="allow-scripts"`:
 * no same-origin, so no storage, cookies or app state) whose CSP allows no network. Inside the frame a blob Worker runs
 * the code, so an endless loop freezes only the worker: the parent terminates the frame when the time limit passes.
 * Model output never reaches this module except as text the learner pressed Run on.
 */

export const RUN_LIMITS = { timeoutMs: 5000, maxLines: 200, maxChars: 20_000, maxSourceBytes: 12 * 1024 } as const;

export type RunStatus = "running" | "done" | "error" | "timeout" | "limit";
export interface RunLine {
  kind: "log" | "error";
  text: string;
}
export interface RunState {
  status: RunStatus;
  lines: RunLine[];
  ms: number;
}

/** The CSP of the frame: scripts only from the frame itself, workers only from blob:, and `connect-src`, `img-src` and the rest fall to `default-src 'none'`. */
export const SANDBOX_CSP = "default-src 'none'; script-src 'unsafe-inline'; worker-src blob:";
export const SANDBOX_ATTR = "allow-scripts";

/** What the worker runs: the network and import APIs are removed first (defence in depth beside the CSP), then the learner's code. */
const WORKER_PRELUDE = `
for (const k of ["fetch","XMLHttpRequest","WebSocket","EventSource","importScripts","indexedDB","caches","WebTransport","navigator"]) { try { Object.defineProperty(self, k, { value: undefined, configurable: false }); } catch (e) {} }
const __fmt = (v) => { if (typeof v === "string") return v; try { return typeof v === "object" && v !== null ? JSON.stringify(v) : String(v); } catch (e) { return String(v); } };
const console = { log: (...a) => postMessage({ k: "log", t: a.map(__fmt).join(" ") }), info: (...a) => postMessage({ k: "log", t: a.map(__fmt).join(" ") }), warn: (...a) => postMessage({ k: "log", t: a.map(__fmt).join(" ") }), error: (...a) => postMessage({ k: "err", t: a.map(__fmt).join(" ") }) };
`;

/** The page the frame loads. The source is embedded as a JSON string with `<` escaped, so it can never close the script tag. */
export function buildSandboxDoc(source: string): string {
  const payload = JSON.stringify(source).replace(/</g, "\\u003c"); // U+2028/2029 are valid inside string literals since ES2019
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${SANDBOX_CSP}"></head><body><script>
const SOURCE = ${payload};
const PRELUDE = ${JSON.stringify(WORKER_PRELUDE).replace(/</g, "\\u003c")};
const send = (m) => parent.postMessage(m, "*");
try {
  const body = PRELUDE + "(async () => {\\n" + SOURCE + "\\n})().then(() => postMessage({ k: 'done' }), (e) => { postMessage({ k: 'err', t: String(e && e.stack ? e.message : e) }); postMessage({ k: 'done' }); });";
  const w = new Worker(URL.createObjectURL(new Blob([body], { type: "text/javascript" })));
  w.onmessage = (e) => send(e.data);
  w.onerror = (e) => { send({ k: "err", t: e.message || "The code could not run." }); send({ k: "done" }); e.preventDefault(); };
} catch (e) { send({ k: "err", t: String(e) }); send({ k: "done" }); }
</script></body></html>`;
}

/** A place code runs. The default is an iframe; tests give a fake. */
export interface RunFrame {
  onMessage(cb: (data: unknown) => void): void;
  destroy(): void;
}
export type FrameFactory = (doc: string) => RunFrame;

export const iframeFrame: FrameFactory = (doc) => {
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", SANDBOX_ATTR);
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.cssText = "position:fixed;width:0;height:0;border:0;opacity:0;pointer-events:none";
  frame.srcdoc = doc;
  let listener: ((e: MessageEvent) => void) | null = null;
  return {
    onMessage(cb) {
      // Only this frame's messages count; a sandboxed frame has an opaque origin, so the window is what identifies it.
      listener = (e) => {
        if (e.source === frame.contentWindow) cb(e.data);
      };
      window.addEventListener("message", listener);
      document.body.appendChild(frame);
    },
    destroy() {
      if (listener) window.removeEventListener("message", listener);
      listener = null;
      frame.remove();
    },
  };
};

export interface RunHandle {
  stop(): void;
  done: Promise<RunState>;
}

/** Run `source`, reporting each change. Ends with `done`, `error`, `timeout` (the frame is destroyed) or `limit` (too much output). */
export function runCode(source: string, onUpdate: (s: RunState) => void, opts: { timeoutMs?: number; createFrame?: FrameFactory; now?: () => number } = {}): RunHandle {
  const timeoutMs = opts.timeoutMs ?? RUN_LIMITS.timeoutMs;
  const now = opts.now ?? (() => performance.now());
  const t0 = now();
  const state: RunState = { status: "running", lines: [], ms: 0 };
  let chars = 0;
  let frame: RunFrame | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let resolve!: (s: RunState) => void;
  const done = new Promise<RunState>((r) => (resolve = r));

  const finish = (status: Exclude<RunStatus, "running">, note?: RunLine) => {
    if (state.status !== "running") return;
    state.status = status;
    state.ms = Math.round(now() - t0);
    if (note) state.lines.push(note);
    if (timer) clearTimeout(timer);
    frame?.destroy();
    frame = null;
    onUpdate({ ...state, lines: [...state.lines] });
    resolve({ ...state, lines: [...state.lines] });
  };

  if (new TextEncoder().encode(source).length > RUN_LIMITS.maxSourceBytes) {
    queueMicrotask(() => finish("error", { kind: "error", text: "This code is too long to run here." }));
    return { stop() {}, done };
  }

  const add = (line: RunLine) => {
    if (state.status !== "running") return;
    chars += line.text.length;
    if (state.lines.length >= RUN_LIMITS.maxLines || chars > RUN_LIMITS.maxChars) return finish("limit", { kind: "error", text: "Stopped: too much output." });
    state.lines.push({ kind: line.kind, text: line.text.slice(0, 2000) });
    state.ms = Math.round(now() - t0);
    onUpdate({ ...state, lines: [...state.lines] });
  };

  frame = (opts.createFrame ?? iframeFrame)(buildSandboxDoc(source));
  frame.onMessage((data) => {
    if (typeof data !== "object" || data === null) return;
    const m = data as { k?: unknown; t?: unknown };
    if (m.k === "log" || m.k === "err") add({ kind: m.k === "log" ? "log" : "error", text: typeof m.t === "string" ? m.t : "" });
    else if (m.k === "done") finish(state.lines.some((l) => l.kind === "error") ? "error" : "done");
  });
  timer = setTimeout(() => finish("timeout", { kind: "error", text: `Stopped after ${Math.round(timeoutMs / 1000)} seconds.` }), timeoutMs);
  return { stop: () => finish("done", { kind: "error", text: "Stopped." }), done };
}
