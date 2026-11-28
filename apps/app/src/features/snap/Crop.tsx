import { Crop as CropIcon, X } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { Button } from "@/components/ui/button";
import { clampCrop, type CropBox } from "./lib/image";

/**
 * Before a photo is read: drag over the question to send only that part (a page with several questions, a screenshot with
 * a toolbar). "Read" sends the box, or the whole photo when nothing is drawn.
 */
export function CropStep({ file, busy, onRead, onCancel }: { file: File; busy: boolean; onRead: (crop: CropBox | null) => void; onCancel: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [box, setBox] = useState<CropBox | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const frame = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);

  const at = (event: PointerEvent) => {
    const rect = frame.current!.getBoundingClientRect();
    return { x: Math.min(Math.max((event.clientX - rect.left) / rect.width, 0), 1), y: Math.min(Math.max((event.clientY - rect.top) / rect.height, 0), 1) };
  };
  const down = (event: PointerEvent) => {
    if (busy) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    start.current = at(event);
    setBox(null);
  };
  const move = (event: PointerEvent) => {
    if (!start.current) return;
    const p = at(event);
    setBox({ x: start.current.x, y: start.current.y, w: p.x - start.current.x, h: p.y - start.current.y });
  };
  const up = () => {
    start.current = null;
    setBox((b) => (b ? clampCrop(b) : null));
  };
  const shown = box ? clampCrop(box) : null;

  return (
    <div className="flex flex-col gap-3">
      <p className="text-small text-ink-2">Drag over the question to read only that part, or read the whole photo.</p>
      {url && (
        <div
          ref={frame}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          className="relative w-fit max-w-full cursor-crosshair touch-none select-none self-center overflow-hidden rounded-[12px] border border-line"
        >
          <img src={url} alt="The photo to read" draggable={false} className="block max-h-[420px] max-w-full" />
          {shown && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute border-2 border-cloud shadow-[0_0_0_9999px_rgb(0_0_0/0.45)]"
              style={{ left: `${shown.x * 100}%`, top: `${shown.y * 100}%`, width: `${shown.w * 100}%`, height: `${shown.h * 100}%` }}
            />
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={busy} onClick={() => onRead(shown)}>
          {shown ? <CropIcon aria-hidden="true" className="size-4" /> : null}
          {shown ? "Read selection" : "Read photo"}
        </Button>
        {shown && (
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setBox(null)}>
            Clear selection
          </Button>
        )}
        <Button size="sm" variant="ghost" disabled={busy} onClick={onCancel}>
          <X aria-hidden="true" className="size-4" /> Cancel
        </Button>
      </div>
    </div>
  );
}
