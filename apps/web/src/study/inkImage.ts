import { widthAt, type Drawing, type Stroke } from "./ink";
import type { InkImage } from "./inkRead";

/** Browser only: drawing strokes on a canvas, and turning a drawing into the picture the model reads. */

export const INK_COLOUR = "#111111";

/** Draw strokes onto a canvas context at `scale` (canvas pixels per logical unit). Pressure sets the width. */
export function paintStrokes(context: CanvasRenderingContext2D, strokes: readonly Stroke[], scale: number, colour = INK_COLOUR) {
  context.lineCap = "round";
  context.lineJoin = "round";
  context.strokeStyle = colour;
  context.fillStyle = colour;
  for (const stroke of strokes) {
    const pts = stroke.points;
    if (pts.length === 1) {
      context.beginPath();
      context.arc(pts[0]!.x * scale, pts[0]!.y * scale, (widthAt(pts[0]!.p) * scale) / 2, 0, Math.PI * 2);
      context.fill();
      continue;
    }
    for (let i = 1; i < pts.length; i += 1) {
      const a = pts[i - 1]!;
      const b = pts[i]!;
      context.lineWidth = widthAt((a.p + b.p) / 2) * scale;
      context.beginPath();
      context.moveTo(a.x * scale, a.y * scale);
      context.lineTo(b.x * scale, b.y * scale);
      context.stroke();
    }
  }
}

/** The longest side of the picture sent to a model. Handwriting reads fine at this size and the request stays small. */
export const INK_IMAGE_SIDE = 1280;

async function pngOf(canvas: HTMLCanvasElement): Promise<InkImage> {
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("encode"))), "image/png"));
  const base64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
  return { mimeType: "image/png", base64 };
}

/** A drawing as a PNG on white, ready for the Kernel. Rejects when the browser cannot make a canvas. */
export async function renderInkImage(drawing: Drawing): Promise<InkImage> {
  const scale = Math.min(1.5, INK_IMAGE_SIDE / Math.max(drawing.width, drawing.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(drawing.width * scale));
  canvas.height = Math.max(1, Math.round(drawing.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("no-canvas");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  paintStrokes(context, drawing.strokes, scale);
  return pngOf(canvas);
}

/**
 * Lines of text drawn in a cursive face on white, as a stand-in for handwriting. The Hybrid Lab uses it for its bundled
 * samples; it is easier to read than real handwriting, so the lab says so.
 */
export async function renderTextAsHandwriting(lines: readonly string[]): Promise<InkImage> {
  const size = 44;
  const canvas = document.createElement("canvas");
  canvas.width = 900;
  canvas.height = Math.max(120, lines.length * (size + 22) + 40);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("no-canvas");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = INK_COLOUR;
  context.font = `${size}px "Segoe Script", "Bradley Hand", "Comic Sans MS", cursive`;
  lines.forEach((line, i) => context.fillText(line, 24, 24 + size + i * (size + 22), canvas.width - 48));
  return pngOf(canvas);
}
