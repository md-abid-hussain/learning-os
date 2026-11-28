import { Play, Square } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { tokenizeLine, type TokenKind } from "../highlight";
import { runCode, type RunHandle, type RunState } from "../sandbox/runner";
import type { CodeB } from "./types";

/** Ink, weight and grey only: teal and indigo mean device and cloud, and nothing else (design-approved §1). */
const TONE: Record<TokenKind, string> = { kw: "font-semibold", str: "", com: "text-ink-2", num: "", plain: "" };

/**
 * Highlighted code, never HTML. JavaScript can be run, only when the learner presses Run, in a sandbox with no network
 * and a time limit (see sandbox/runner.ts). The learner may edit the code first; what they run is what they typed.
 */
export default function CodeView({ block }: { block: CodeB }) {
  const canRun = block.runnable && block.language === "javascript";
  const [source, setSource] = useState(block.source);
  const [editing, setEditing] = useState(false);
  const [run, setRun] = useState<RunState | null>(null);
  const handle = useRef<RunHandle | null>(null);
  useEffect(() => () => handle.current?.stop(), []);

  const lines = useMemo(() => source.split("\n").map((l) => tokenizeLine(l, block.language)), [source, block.language]);
  const hl = new Set(block.highlight);
  const running = run?.status === "running";

  const start = () => {
    handle.current?.stop();
    setRun({ status: "running", lines: [], ms: 0 });
    handle.current = runCode(source, setRun);
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex h-[22px] items-center rounded-[6px] bg-surface-2 px-2 font-mono text-caption text-ink-2">{block.language}</span>
        {canRun && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-pressed={editing}
              onClick={() => setEditing((e) => !e)}
              className={cn("h-7 rounded-[7px] border border-line px-2.5 text-caption font-medium text-ink", editing ? "bg-surface-2" : "bg-surface hover:bg-surface-2")}
            >
              Edit
            </button>
            {running ? (
              <Button size="sm" variant="outline" onClick={() => handle.current?.stop()}>
                <Square aria-hidden="true" className="!size-3.5" /> Stop
              </Button>
            ) : (
              <Button size="sm" onClick={start}>
                <Play aria-hidden="true" className="!size-3.5" /> Run
              </Button>
            )}
          </div>
        )}
      </div>
      {editing ? (
        <textarea
          value={source}
          onChange={(e) => setSource(e.target.value)}
          spellCheck={false}
          aria-label="Code you can edit and run"
          rows={Math.min(18, Math.max(4, source.split("\n").length + 1))}
          className="w-full resize-y rounded-[8px] border border-line bg-surface-2 p-3 font-mono text-[13px] leading-5 text-ink outline-none focus-visible:border-ink"
        />
      ) : (
        <pre className="overflow-x-auto rounded-[8px] border border-line bg-surface-2 py-3 font-mono text-[13px] leading-5 text-ink" tabIndex={0} aria-label={`${block.language} code`}>
          <code className="grid">
            {lines.map((toks, i) => (
              <span key={i} className={cn("grid grid-cols-[2.5rem_1fr] pr-4", hl.has(i + 1) && "bg-ink/5")}>
                <span aria-hidden="true" className="select-none pr-3.5 text-right text-ink-2">{i + 1}</span>
                <span className="whitespace-pre">
                  {toks.length === 0 ? " " : toks.map((t, j) => <span key={j} className={TONE[t.kind]}>{t.text}</span>)}
                </span>
              </span>
            ))}
          </code>
        </pre>
      )}
      {block.runnable && !canRun && <p className="text-small text-ink-2">Running {block.language} is not available here yet; you can read and copy it.</p>}
      {run && (
        <div role="log" aria-live="polite" aria-label="Output" className="rounded-[8px] border border-line bg-surface px-3.5 py-2.5 font-mono text-[13px] leading-5 text-ink">
          {run.lines.length === 0 && run.status === "running" && <span className="text-ink-2">Running…</span>}
          {run.lines.length === 0 && run.status === "done" && <span className="text-ink-2">Finished with no output.</span>}
          {run.lines.map((l, i) => (
            <div key={i} className={cn("whitespace-pre-wrap break-words", l.kind === "error" && "text-danger")}>{l.text}</div>
          ))}
          {run.status !== "running" && <div className="mt-1 text-ink-2">{run.status === "timeout" ? "Time limit reached" : run.status === "limit" ? "Output limit reached" : `Done in ${run.ms} ms`}. No network access.</div>}
        </div>
      )}
    </div>
  );
}
