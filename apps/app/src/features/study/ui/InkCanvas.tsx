import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { Eraser, Keyboard, PenLine, Redo2, Trash2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { countLines, emptyHistory, inkReducer, nextStrokeId, pressureOf, type Drawing, type InkPoint, type Stroke } from "../lib/ink";
import { paintStrokes } from "../lib/inkImage";

/**
 * The paper the learner writes on: pen (with pressure), finger or mouse, an eraser, undo, redo and clear. Points are stored in a
 * fixed logical space (1000 wide), so a drawing looks the same at any width and the picture sent to the model does not depend on
 * the screen. A pen in range ignores touch (palm rejection). The paper cannot be typed into, so the "Type instead" button is
 * always in the toolbar for anyone who cannot or would rather not draw.
 */

const LOGICAL_WIDTH = 1000;
const ERASER_RADIUS = 14;
type Tool = "pen" | "eraser";

export interface InkCanvasProps {
  /** The drawing to start from (a saved one). Changing it later does not reset the paper; remount with a new key to do that. */
  initial?: Drawing | null;
  /** Called after every change with the whole drawing. */
  onChange(drawing: Drawing): void;
  /** Locks the paper and the tools (a submitted test, or while the page is being read). */
  disabled?: boolean;
  /** "Type instead" is always offered where an answer is asked for. */
  onTypeInstead?(): void;
  /** Focus lands here when asked for (for "Back to my page"). */
  paperRef?: React.RefObject<HTMLDivElement | null>;
  className?: string;
}

/** The logical height: taller on a narrow screen, where there is less width to write in. */
const heightFor = (cssWidth: number) => (cssWidth < 560 ? 1100 : 600);

export function InkCanvas({ initial, onChange, disabled = false, onTypeInstead, paperRef, className }: InkCanvasProps) {
  const [history, dispatch] = useReducer(inkReducer, undefined, () => emptyHistory(initial?.strokes ?? []));
  const [tool, setTool] = useState<Tool>("pen");
  const size = useRef<{ width: number; height: number }>(initial ? { width: initial.width, height: initial.height } : { width: LOGICAL_WIDTH, height: 0 });
  if (size.current.height === 0) size.current.height = heightFor(typeof window === "undefined" ? 800 : Math.min(window.innerWidth, 1000));

  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const live = useRef<{ stroke: Stroke; pointerId: number } | null>(null);
  const lastPen = useRef(0);
  const historyRef = useRef(history);
  historyRef.current = history;
  const changed = useRef(onChange);
  changed.current = onChange;

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
    paintStrokes(context, historyRef.current.strokes, canvas.width / size.current.width);
  }, []);

  // Match the canvas's pixels to its size on screen (and to the screen's density) so lines stay sharp.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof ResizeObserver === "undefined") return;
    const fit = () => {
      const ratio = window.devicePixelRatio || 1;
      const width = Math.max(1, Math.round(canvas.clientWidth * ratio));
      const height = Math.round(width * (size.current.height / size.current.width));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
        redraw();
      }
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [redraw]);

  const reported = useRef(history.strokes);
  useEffect(() => {
    redraw();
    if (reported.current !== history.strokes) {
      reported.current = history.strokes;
      changed.current({ ...size.current, strokes: history.strokes });
    }
  }, [history.strokes, redraw]);

  const pointOf = (event: React.PointerEvent): InkPoint => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return { x: ((event.clientX - rect.left) * size.current.width) / rect.width, y: ((event.clientY - rect.top) * size.current.height) / rect.height, p: pressureOf(event) };
  };

  const onPointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (disabled || live.current || (event.pointerType === "mouse" && event.button !== 0)) return;
    if (event.pointerType === "pen") lastPen.current = Date.now();
    // Palm rejection: a hand resting on the screen while the pen is in use draws nothing.
    else if (event.pointerType === "touch" && Date.now() - lastPen.current < 2000) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    wrapRef.current?.focus({ preventScroll: true });
    const point = pointOf(event);
    if (tool === "eraser") {
      live.current = { stroke: { id: -1, points: [] }, pointerId: event.pointerId };
      dispatch({ type: "erase", at: point, radius: ERASER_RADIUS });
      return;
    }
    live.current = { stroke: { id: nextStrokeId(historyRef.current.strokes), points: [point] }, pointerId: event.pointerId };
    const context = canvasRef.current!.getContext("2d");
    if (context) paintStrokes(context, [live.current.stroke], canvasRef.current!.width / size.current.width);
  };

  const onPointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (event.pointerType === "pen") lastPen.current = Date.now();
    const current = live.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const events = typeof event.nativeEvent.getCoalescedEvents === "function" ? event.nativeEvent.getCoalescedEvents() : [];
    const sources = events.length > 0 ? events : [event.nativeEvent];
    const rect = canvasRef.current!.getBoundingClientRect();
    const context = canvasRef.current!.getContext("2d");
    const scale = canvasRef.current!.width / size.current.width;
    for (const source of sources) {
      const point: InkPoint = {
        x: ((source.clientX - rect.left) * size.current.width) / rect.width,
        y: ((source.clientY - rect.top) * size.current.height) / rect.height,
        p: pressureOf(source),
      };
      if (tool === "eraser") {
        dispatch({ type: "erase", at: point, radius: ERASER_RADIUS });
        continue;
      }
      const before = current.stroke.points[current.stroke.points.length - 1];
      current.stroke.points.push(point);
      if (before && context) paintStrokes(context, [{ id: -1, points: [before, point] }], scale);
    }
  };

  const finish = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const current = live.current;
    if (!current || current.pointerId !== event.pointerId) return;
    live.current = null;
    if (tool === "pen" && current.stroke.points.length > 0) dispatch({ type: "add", stroke: current.stroke });
  };

  const cancel = () => {
    // The browser took the pointer (a scroll or a gesture): the stroke so far is dropped and the paper redrawn.
    live.current = null;
    redraw();
  };

  const toolbarKeys = (event: React.KeyboardEvent) => {
    if (disabled) return;
    const typing = event.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName);
    if (typing) return;
    const key = event.key.toLowerCase();
    if ((event.ctrlKey || event.metaKey) && key === "z") {
      event.preventDefault();
      dispatch({ type: event.shiftKey ? "redo" : "undo" });
    } else if (!event.ctrlKey && !event.metaKey && !event.altKey && (key === "p" || key === "e")) {
      setTool(key === "p" ? "pen" : "eraser");
    }
  };

  const lines = countLines(history.strokes);
  const written = history.strokes.length > 0;
  const canUndo = history.past.length > 0 && !disabled;
  const canRedo = history.future.length > 0 && !disabled;

  return (
    <div className={cn("space-y-2", className)} onKeyDown={toolbarKeys}>
      <div role="toolbar" aria-label="Ink tools" className="flex flex-wrap items-center gap-1.5">
        <Button type="button" size="sm" variant={tool === "pen" ? "default" : "outline"} aria-pressed={tool === "pen"} disabled={disabled} onClick={() => setTool("pen")} className="pointer-coarse:h-11 pointer-coarse:min-w-11 max-sm:px-2">
          <PenLine aria-hidden />
          <span className="max-sm:sr-only">Pen (P)</span>
        </Button>
        <Button type="button" size="sm" variant={tool === "eraser" ? "default" : "outline"} aria-pressed={tool === "eraser"} disabled={disabled} onClick={() => setTool("eraser")} className="pointer-coarse:h-11 pointer-coarse:min-w-11 max-sm:px-2">
          <Eraser aria-hidden />
          <span className="max-sm:sr-only">Eraser (E)</span>
        </Button>
        <Button type="button" size="sm" variant="outline" disabled={!canUndo} onClick={() => dispatch({ type: "undo" })} className="pointer-coarse:h-11 pointer-coarse:min-w-11 max-sm:px-2">
          <Undo2 aria-hidden />
          <span className="max-sm:sr-only">Undo</span>
        </Button>
        <Button type="button" size="sm" variant="outline" disabled={!canRedo} onClick={() => dispatch({ type: "redo" })} className="pointer-coarse:h-11 pointer-coarse:min-w-11 max-sm:px-2">
          <Redo2 aria-hidden />
          <span className="max-sm:sr-only">Redo</span>
        </Button>
        <Button type="button" size="sm" variant="outline" disabled={disabled || !written} onClick={() => dispatch({ type: "clear" })} className="pointer-coarse:h-11 pointer-coarse:min-w-11 max-sm:px-2">
          <Trash2 aria-hidden />
          <span className="max-sm:sr-only">Clear</span>
        </Button>
        {onTypeInstead && (
          <Button type="button" size="sm" variant="ghost" onClick={onTypeInstead} className="ml-auto max-sm:px-2">
            <Keyboard aria-hidden />
            <span className="max-sm:sr-only">Type instead</span>
          </Button>
        )}
      </div>
      <div
        ref={(node) => {
          wrapRef.current = node;
          if (paperRef) paperRef.current = node;
        }}
        role="application"
        aria-roledescription="drawing canvas"
        aria-label={`Answer canvas, ${lines} ${lines === 1 ? "line" : "lines"} written. Type instead is in the toolbar.`}
        aria-disabled={disabled || undefined}
        tabIndex={0}
        className={cn(
          "relative w-full overflow-hidden rounded-card border border-line bg-white text-black outline-none focus-visible:ring-2 focus-visible:ring-cloud",
          // Ruled paper: faint lines every 60 logical units.
          "[background-image:repeating-linear-gradient(to_bottom,transparent_0,transparent_calc(10%_-_1px),#d9dde3_calc(10%_-_1px),#d9dde3_10%)]",
          disabled && "opacity-60",
        )}
        style={{ aspectRatio: `${size.current.width} / ${size.current.height}` }}
      >
        <canvas
          ref={canvasRef}
          aria-hidden
          className="absolute inset-0 block size-full touch-none"
          style={{ cursor: disabled ? "default" : tool === "eraser" ? "cell" : "crosshair" }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={finish}
          onPointerCancel={cancel}
        />
        {!written && (
          <p aria-hidden className="pointer-events-none absolute left-4 top-3 text-body text-neutral-500">
            Write your working here
          </p>
        )}
      </div>
    </div>
  );
}
