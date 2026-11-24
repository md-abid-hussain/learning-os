import type { GeometryB } from "./blocks/types";

type Obj = GeometryB["objects"][number];
type Pt = { x: number; y: number };

export function pointMap(objects: readonly Obj[]): Map<string, Pt> {
  const m = new Map<string, Pt>();
  for (const o of objects) if (o.shape === "point") m.set(o.id, { x: o.x, y: o.y });
  return m;
}

/** The box that holds every object, padded, then widened to the aspect ratio so a circle stays round. */
export function boundsOf(objects: readonly Obj[], aspect: number): { x0: number; x1: number; y0: number; y1: number } {
  const pts = pointMap(objects);
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  const add = (x: number, y: number) => {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  };
  for (const p of pts.values()) add(p.x, p.y);
  for (const o of objects) if (o.shape === "circle") {
    const c = pts.get(o.center);
    if (c) {
      add(c.x - o.radius, c.y - o.radius);
      add(c.x + o.radius, c.y + o.radius);
    }
  }
  if (!Number.isFinite(x0)) return { x0: -1, x1: 1, y0: -1, y1: 1 };
  let w = Math.max(x1 - x0, 1e-6);
  let h = Math.max(y1 - y0, 1e-6);
  const padX = w * 0.12 + 0.2;
  const padY = h * 0.12 + 0.2;
  x0 -= padX; x1 += padX; y0 -= padY; y1 += padY;
  w = x1 - x0; h = y1 - y0;
  if (w / h < aspect) {
    const nw = h * aspect;
    x0 -= (nw - w) / 2; x1 += (nw - w) / 2;
  } else {
    const nh = w / aspect;
    y0 -= (nh - h) / 2; y1 += (nh - h) / 2;
  }
  return { x0, x1, y0, y1 };
}

/** Interior angle at `vertex` between rays to a and b, in degrees (0 to 180). */
export function angleDeg(a: Pt, v: Pt, b: Pt): number {
  const ax = a.x - v.x, ay = a.y - v.y, bx = b.x - v.x, by = b.y - v.y;
  const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
  if (la === 0 || lb === 0) return 0;
  const c = Math.min(1, Math.max(-1, (ax * bx + ay * by) / (la * lb)));
  return (Math.acos(c) * 180) / Math.PI;
}

export const dist = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y);
