import { z } from "zod";

/**
 * The ink drawing as data: strokes of points, the undo history, erasing, and how a drawing is saved. Everything here is pure
 * (no canvas, no DOM) so it can be tested; `inkImage.ts` turns a drawing into the picture the model reads.
 */

export interface InkPoint {
  x: number;
  y: number;
  /** Pen pressure 0..1. A mouse or a finger that reports none is stored as 0.5. */
  p: number;
}
export interface Stroke {
  id: number;
  points: InkPoint[];
}
export interface Drawing {
  /** The size of the paper the points were drawn on, in CSS pixels. */
  width: number;
  height: number;
  strokes: Stroke[];
}

export const MAX_STROKES = 2_000;
export const MAX_POINTS_PER_STROKE = 4_000;

/** The pressure to store for a pointer event: pens report it, mice and fingers often report 0 or a constant. */
export const pressureOf = (event: { pressure: number; pointerType: string }): number =>
  event.pointerType === "pen" && event.pressure > 0 ? Math.min(1, event.pressure) : 0.5;

/** The line width at a pressure: 1.5 px at the lightest touch, 5 px at the hardest. */
export const widthAt = (pressure: number): number => 1.5 + Math.min(1, Math.max(0, pressure)) * 3.5;

// ---- Undo, redo, clear, erase -------------------------------------------------------------------

export interface InkHistory {
  strokes: Stroke[];
  past: Stroke[][];
  future: Stroke[][];
}
export const emptyHistory = (strokes: Stroke[] = []): InkHistory => ({ strokes, past: [], future: [] });

export type InkAction =
  | { type: "add"; stroke: Stroke }
  | { type: "erase"; at: InkPoint; radius: number }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "clear" };

const PAST_LIMIT = 100;

const commit = (state: InkHistory, strokes: Stroke[]): InkHistory => ({
  strokes,
  past: [...state.past, state.strokes].slice(-PAST_LIMIT),
  future: [],
});

/** One step of the drawing. Every change, including Clear, can be undone; a new change drops what could be redone. */
export function inkReducer(state: InkHistory, action: InkAction): InkHistory {
  switch (action.type) {
    case "add":
      if (action.stroke.points.length === 0 || state.strokes.length >= MAX_STROKES) return state;
      return commit(state, [...state.strokes, { ...action.stroke, points: action.stroke.points.slice(0, MAX_POINTS_PER_STROKE) }]);
    case "erase": {
      const kept = eraseAt(state.strokes, action.at, action.radius);
      return kept.length === state.strokes.length ? state : commit(state, kept);
    }
    case "undo": {
      const previous = state.past[state.past.length - 1];
      return previous ? { strokes: previous, past: state.past.slice(0, -1), future: [state.strokes, ...state.future] } : state;
    }
    case "redo": {
      const next = state.future[0];
      return next ? { strokes: next, past: [...state.past, state.strokes], future: state.future.slice(1) } : state;
    }
    case "clear":
      return state.strokes.length === 0 ? state : commit(state, []);
  }
}

const distanceToSegment = (p: InkPoint, a: InkPoint, b: InkPoint): number => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSq));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
};

/** The strokes that stay after an eraser of `radius` touches the paper at `at`: any stroke it touches is removed whole. */
export function eraseAt(strokes: Stroke[], at: InkPoint, radius: number): Stroke[] {
  return strokes.filter((stroke) => {
    const pts = stroke.points;
    if (pts.length === 1) return Math.hypot(pts[0]!.x - at.x, pts[0]!.y - at.y) > radius;
    for (let i = 1; i < pts.length; i += 1) if (distanceToSegment(at, pts[i - 1]!, pts[i]!) <= radius) return false;
    return true;
  });
}

// ---- Lines ------------------------------------------------------------------------------------

/** How many lines of writing the drawing holds, by grouping strokes whose vertical middles are close. For the canvas's accessible name. */
export function countLines(strokes: Stroke[]): number {
  if (strokes.length === 0) return 0;
  const spans = strokes.map((s) => {
    let min = Infinity;
    let max = -Infinity;
    for (const p of s.points) {
      if (p.y < min) min = p.y;
      if (p.y > max) max = p.y;
    }
    return { min, max };
  });
  const heights = spans.map((s) => s.max - s.min).sort((a, b) => a - b);
  const typical = Math.max(12, heights[Math.floor(heights.length / 2)] ?? 12);
  const middles = spans.map((s) => (s.min + s.max) / 2).sort((a, b) => a - b);
  let lines = 1;
  for (let i = 1; i < middles.length; i += 1) if (middles[i]! - middles[i - 1]! > typical * 0.9) lines += 1;
  return lines;
}

// ---- Saving -----------------------------------------------------------------------------------

const PointSchema = z.object({ x: z.number().finite(), y: z.number().finite(), p: z.number().min(0).max(1) });
const DrawingSchema = z.object({
  v: z.literal(1),
  width: z.number().positive().max(10_000),
  height: z.number().positive().max(10_000),
  strokes: z.array(z.object({ id: z.number().int(), points: z.array(PointSchema).min(1).max(MAX_POINTS_PER_STROKE) })).max(MAX_STROKES),
});

export const serializeDrawing = (drawing: Drawing): string => JSON.stringify({ v: 1, ...drawing });

/** A saved drawing, or null when the text is missing, from another version, or damaged (never partly used). */
export function parseDrawing(text: string | null): Drawing | null {
  if (!text) return null;
  try {
    const parsed = DrawingSchema.safeParse(JSON.parse(text));
    return parsed.success ? { width: parsed.data.width, height: parsed.data.height, strokes: parsed.data.strokes } : null;
  } catch {
    return null;
  }
}

/** The next free stroke id. */
export const nextStrokeId = (strokes: Stroke[]): number => strokes.reduce((max, s) => Math.max(max, s.id), 0) + 1;
