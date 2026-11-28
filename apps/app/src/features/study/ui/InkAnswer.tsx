import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Cloud, Keyboard, TriangleAlert } from "lucide-react";
import { KernelError, StructuredOutputError, type Trace } from "@learning-os/kernel";
import { getKernel, trackedKernel, useRuntime } from "@/kernel/runtime";
import { ResultChip } from "@/features/route";
import { Button } from "@/components/ui/button";
import { announce } from "@/kernel/live";
import { storage } from "@/kernel/storage";
import { autoCloudCheck } from "../lib/cloudCheckSetting";
import { parseDrawing, serializeDrawing, type Drawing } from "../lib/ink";
import { renderInkImage } from "../lib/inkImage";
import { answerFromLines, readInk, readInkTask, type InkImage, type ReadLine } from "../lib/inkRead";
import { InkCanvas } from "./InkCanvas";

/**
 * A handwritten answer (S5.1): the paper, then "Check my working", which reads the page through the Kernel (on this device when
 * its model is ready) and always shows what it read for the learner to fix before anything is marked. Only the confirmed lines
 * go on, as text, so grading never sees the picture and a misread cannot cost marks unseen. The strokes are saved on this device
 * as the learner writes, and "Type instead" is always one press away.
 */

type Stage =
  | { name: "writing" }
  | { name: "reading"; cloud: boolean }
  | { name: "readback"; lines: ReadLine[]; trace: Trace; unsure: boolean; readable: boolean; escalated: boolean; cloudAsk: "idle" | "reading" | "unavailable" }
  | { name: "failed"; message: string };

export interface InkAnswerProps {
  /** Where the strokes are kept on this device, one place per question (per attempt, in a test). */
  storageKey: string;
  disabled?: boolean;
  /** The confirmed lines, as the text to mark. */
  onConfirmed(answer: string): void;
  onTypeInstead(): void;
}

const SAVE_EVERY_MS = 2000;

export function InkAnswer({ storageKey, disabled = false, onConfirmed, onTypeInstead }: InkAnswerProps) {
  const { online } = useRuntime();
  const [stage, setStage] = useState<Stage>({ name: "writing" });
  // The saved page is read once, when this answer first opens; the canvas keeps its own state after that.
  const initial = useMemo(() => parseDrawing(storage.get(storageKey)), [storageKey]);
  const drawing = useRef<Drawing | null>(initial);
  const image = useRef<InkImage | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const abort = useRef<AbortController | null>(null);
  const paperRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [blank, setBlank] = useState(!initial || initial.strokes.length === 0);
  const [edited, setEdited] = useState<string[]>([]);

  const confirmed = useRef(false);
  useEffect(() => {
    const flush = () => {
      clearTimeout(saveTimer.current);
      const page = drawing.current;
      if (confirmed.current) return;
      if (!page || page.strokes.length === 0) storage.remove(storageKey);
      else storage.set(storageKey, serializeDrawing(page));
    };
    addEventListener("pagehide", flush);
    return () => {
      removeEventListener("pagehide", flush);
      // Leaving (Next, Type instead, another screen) writes what was drawn in the last two seconds instead of dropping it.
      flush();
      abort.current?.abort();
    };
  }, [storageKey]);

  const save = useCallback(
    (next: Drawing) => {
      drawing.current = next;
      setBlank(next.strokes.length === 0);
      clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => (next.strokes.length === 0 ? storage.remove(storageKey) : storage.set(storageKey, serializeDrawing(next))), SAVE_EVERY_MS);
    },
    [storageKey],
  );

  // What "Check my working" would do right now, for the status line and the hint under the button.
  const runtime = useRuntime();
  const planned = useMemo(() => {
    const decision = getKernel()?.plan(readInkTask({ mimeType: "image/png", base64: "" }));
    return !decision ? "cloud" : decision.action === "run" ? decision.target : decision.action === "queue" ? "queued" : "blocked";
  }, [runtime.online, runtime.device, runtime.routePref]); // eslint-disable-line react-hooks/exhaustive-deps

  const read = async (cloud: boolean) => {
    const kernel = trackedKernel();
    const page = drawing.current;
    if (!kernel || !page || page.strokes.length === 0) {
      setStage({ name: "failed", message: "There's no model to read it with right now. Type your answer instead." });
      return;
    }
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setStage((now) => (cloud && now.name === "readback" ? { ...now, cloudAsk: "reading" } : { name: "reading", cloud }));
    try {
      image.current = await renderInkImage(page);
      const result = await readInk(kernel, image.current, { cloud, autoEscalate: autoCloudCheck.get(), signal: controller.signal });
      if (controller.signal.aborted) return;
      if (result.status === "stayed") {
        setStage((now) => (now.name === "readback" ? { ...now, cloudAsk: "unavailable" } : now));
        return;
      }
      if (result.status === "queued") {
        setStage({ name: "failed", message: "You're offline. Type your answer instead." });
        return;
      }
      setEdited(result.lines.map((l) => l.text));
      setStage({ name: "readback", lines: result.lines, trace: result.trace, unsure: result.unsure, readable: result.readable, escalated: result.escalated, cloudAsk: "idle" });
      announce("Is this what you wrote? Check the lines we read.");
      setTimeout(() => headingRef.current?.focus(), 0);
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof KernelError) {
        setStage({ name: "failed", message: error.code === "OFFLINE" ? "You're offline and this device has no model ready to read it. Type your answer instead." : "Nothing can read your handwriting right now. Type your answer instead." });
      } else if (error instanceof StructuredOutputError) {
        setStage({ name: "failed", message: "That didn't work. Try again, or type it instead." });
      } else {
        setStage({ name: "failed", message: "That didn't work. Try again, or type it instead." });
      }
    }
  };

  const backToPage = () => {
    setStage({ name: "writing" });
    setTimeout(() => paperRef.current?.focus(), 0);
  };

  const locked = disabled || stage.name === "reading" || stage.name === "readback";

  return (
    <div className="space-y-3">
      <InkCanvas key={storageKey} initial={initial} onChange={save} disabled={locked} onTypeInstead={onTypeInstead} paperRef={paperRef} />

      {stage.name === "writing" && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-caption text-ink-2">Autosaved. Write with a pen, finger or mouse.</p>
          <div className="flex flex-col items-end gap-1">
            <Button type="button" size="sm" disabled={disabled || blank} onClick={() => void read(false)}>
              Check my working
            </Button>
            {!blank && (
              <p className="text-caption text-ink-2">
                {planned === "device" ? "Read on this device first." : planned === "cloud" ? "Read in the cloud: this device has no model ready." : "Can't be read right now."}
              </p>
            )}
          </div>
        </div>
      )}

      {stage.name === "reading" && (
        <p role="status" aria-live="polite" className="text-small text-ink-2">
          {stage.cloud ? "Reading your handwriting in the cloud…" : planned === "cloud" ? "Reading your handwriting in the cloud…" : "Reading your handwriting on this device…"}
        </p>
      )}

      {stage.name === "failed" && (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-offline-soft p-3 text-small">
          <TriangleAlert aria-hidden className="size-4 text-warn" />
          <span className="min-w-0 flex-1">{stage.message}</span>
          <Button type="button" size="sm" variant="outline" onClick={() => void read(false)}>
            Try again
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={onTypeInstead}>
            <Keyboard aria-hidden />
            Type it instead
          </Button>
        </div>
      )}

      {stage.name === "readback" && (
        <section aria-labelledby={`readback-${storageKey}`} className="space-y-3 rounded-card border border-line bg-surface p-4 shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 id={`readback-${storageKey}`} ref={headingRef} tabIndex={-1} className="text-h3 font-semibold outline-none">
              Is this what you wrote?
            </h3>
            <ResultChip trace={stage.trace} />
          </div>
          <p className="text-small text-ink-2">Fix anything we misread, then check it. Grading uses these lines, not the picture.</p>

          {stage.unsure && (
            <div className="space-y-2 rounded-md border border-line bg-offline-soft p-3 text-small">
              <p className="flex items-start gap-2">
                <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warn" />
                {!stage.readable
                  ? "We couldn't read any of this."
                  : `Some of ${stage.lines.flatMap((l, i) => (l.hard ? [`line ${i + 1}`] : [])).join(", ")} ${stage.lines.filter((l) => l.hard).length === 1 ? "is" : "are"} hard to read.`}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {stage.trace.target === "device" && stage.cloudAsk !== "unavailable" && online && (
                  <Button type="button" size="sm" variant="outline" disabled={stage.cloudAsk === "reading"} onClick={() => void read(true)}>
                    <Cloud aria-hidden />
                    {stage.cloudAsk === "reading" ? "Reading in the cloud…" : "Ask the cloud to read it"}
                  </Button>
                )}
                <Button type="button" size="sm" variant="ghost" onClick={onTypeInstead}>
                  <Keyboard aria-hidden />
                  Type it instead
                </Button>
              </div>
              {stage.trace.target === "device" && (stage.cloudAsk === "unavailable" || !online) && (
                <p className="text-caption text-ink-2">{!online ? "You're offline, so only this device can read it." : "The cloud can't read it here."} Fix the lines below, or type them instead.</p>
              )}
            </div>
          )}

          {stage.lines.length > 0 && (
            <ol className="space-y-2">
              {stage.lines.map((line, i) => (
                <li key={i} className="space-y-1">
                  <label htmlFor={`${storageKey}-line-${i}`} className="text-caption font-medium text-ink-2">
                    Line {i + 1}
                    {line.hard ? " (hard to read)" : ""}
                  </label>
                  <input
                    id={`${storageKey}-line-${i}`}
                    value={edited[i] ?? line.text}
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(e) => setEdited((now) => now.map((v, j) => (j === i ? e.target.value : v)))}
                    className="h-11 w-full rounded-control border border-line bg-paper px-3 font-mono text-small outline-none focus-visible:border-cloud"
                  />
                </li>
              ))}
            </ol>
          )}

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={answerFromLines(edited).length === 0}
              onClick={() => {
                // The page has been read and confirmed as text; a fresh page opens next time.
                confirmed.current = true;
                clearTimeout(saveTimer.current);
                storage.remove(storageKey);
                onConfirmed(answerFromLines(edited));
              }}
             
            >
              Looks right, check it
            </Button>
            <Button type="button" variant="ghost" onClick={backToPage}>
              Back to my page
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}
