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
export const SANDBOX_CSP = "default-src 'none'; script-src 'self'; worker-src blob:";
export const SANDBOX_ATTR = "allow-scripts";

/** The static page the frame loads (public/sandbox). It has no inline script, so the app's own policy can forbid inline scripts. */
export const SANDBOX_FRAME_URL = "/sandbox/frame.html";

/** A place code runs. The default is an iframe; tests give a fake. */
export interface RunFrame {
  onMessage(cb: (data: unknown) => void): void;
  destroy(): void;
}
/** Makes the place for `source` to run. The default loads the static frame and sends it the source once it says it is ready. */
export type FrameFactory = (source: string) => RunFrame;

export const iframeFrame: FrameFactory = (source) => {
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", SANDBOX_ATTR);
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.cssText = "position:fixed;width:0;height:0;border:0;opacity:0;pointer-events:none";
  frame.src = SANDBOX_FRAME_URL;
  let listener: ((e: MessageEvent) => void) | null = null;
  return {
    onMessage(cb) {
      // Only this frame's messages count; a sandboxed frame has an opaque origin, so the window is what identifies it.
      listener = (e) => {
        if (e.source !== frame.contentWindow) return;
        // The page says it is ready, and the source goes to it in reply: it is never part of the page.
        if (typeof e.data === "object" && e.data !== null && (e.data as { k?: unknown }).k === "ready") return void frame.contentWindow?.postMessage({ type: "run", source }, "*");
        cb(e.data);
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

  frame = (opts.createFrame ?? iframeFrame)(source);
  frame.onMessage((data) => {
    if (typeof data !== "object" || data === null) return;
    const m = data as { k?: unknown; t?: unknown };
    if (m.k === "log" || m.k === "err") add({ kind: m.k === "log" ? "log" : "error", text: typeof m.t === "string" ? m.t : "" });
    else if (m.k === "done") finish(state.lines.some((l) => l.kind === "error") ? "error" : "done");
  });
  timer = setTimeout(() => finish("timeout", { kind: "error", text: `Stopped after ${Math.round(timeoutMs / 1000)} seconds.` }), timeoutMs);
  return { stop: () => finish("done", { kind: "error", text: "Stopped." }), done };
}
