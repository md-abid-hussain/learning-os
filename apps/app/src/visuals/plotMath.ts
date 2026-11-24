import { evalExpr, parseExpr, type Expr } from "@learning-os/schema";

export interface PlotSeries {
  expr: string;
  label?: string;
  /** Polyline segments in data space; a gap (non-finite value, or a jump across the window) starts a new segment. */
  segments: { x: number; y: number }[][];
}

export const PLOT_POINTS = 240;

/** "Nice" tick values for [min, max], about `target` of them. */
export function niceTicks(min: number, max: number, target = 6): number[] {
  const span = max - min;
  if (!(span > 0) || !Number.isFinite(span)) return [min];
  const raw = span / target;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-9; v += step) out.push(Number(v.toPrecision(12)));
  return out;
}

/** Sample every function over the x domain. Expressions go through the safe parser; nothing is evaluated as script. */
export function samplePlot(functions: readonly { expr: string; label?: string }[], xMin: number, xMax: number, yClip?: { min: number; max: number }): PlotSeries[] {
  return functions.map((f) => {
    let tree: Expr;
    try {
      tree = parseExpr(f.expr);
    } catch {
      return { ...f, segments: [] };
    }
    const segments: { x: number; y: number }[][] = [];
    let cur: { x: number; y: number }[] = [];
    let prev: number | null = null;
    let height = yClip ? yClip.max - yClip.min : Infinity;
    if (!yClip) {
      // No y range given: judge a "jump" against the spread of the middle 90% of the values.
      const ys: number[] = [];
      for (let k = 0; k <= PLOT_POINTS; k++) {
        const v = evalExpr(tree, xMin + ((xMax - xMin) * k) / PLOT_POINTS);
        if (Number.isFinite(v)) ys.push(v);
      }
      ys.sort((a, b) => a - b);
      if (ys.length > 10) height = Math.max(ys[Math.floor(ys.length * 0.95)]! - ys[Math.floor(ys.length * 0.05)]!, 1e-9);
    }
    for (let k = 0; k <= PLOT_POINTS; k++) {
      const x = xMin + ((xMax - xMin) * k) / PLOT_POINTS;
      const y = evalExpr(tree, x);
      // A pole (tan, 1/x) jumps across the window: break the line instead of drawing a vertical streak.
      const jump = prev !== null && Number.isFinite(y) && Math.abs(y - prev) > height * 3;
      if (!Number.isFinite(y) || jump) {
        if (cur.length > 1) segments.push(cur);
        cur = [];
        prev = null;
        if (!Number.isFinite(y)) continue;
      }
      cur.push({ x, y });
      prev = y;
    }
    if (cur.length > 1) segments.push(cur);
    return { ...f, segments };
  });
}

/** The y range to show: sampled range with a margin, ignoring the extreme 2% so one huge value cannot flatten the rest. */
export function autoYRange(series: PlotSeries[]): { min: number; max: number } {
  const ys = series
    .flatMap((s) => s.segments.flat().map((p) => p.y))
    .sort((a, b) => a - b);
  if (ys.length === 0) return { min: -1, max: 1 };
  const lo = ys[Math.floor(ys.length * 0.02)]!;
  const hi = ys[Math.ceil(ys.length * 0.98) - 1]!;
  const pad = (hi - lo || 1) * 0.1;
  return { min: lo - pad, max: hi + pad };
}

/** f(x) for the hover readout. */
export function valueAt(expr: string, x: number): number | null {
  try {
    const v = evalExpr(parseExpr(expr), x);
    return Number.isFinite(v) ? v : null;
  } catch {
    return null;
  }
}

export const fmt = (n: number): string => (Math.abs(n) >= 1e4 || (n !== 0 && Math.abs(n) < 1e-3) ? n.toExponential(2) : String(Number(n.toPrecision(4))));
