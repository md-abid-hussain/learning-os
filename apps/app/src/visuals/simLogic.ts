import { SIM_SPECS, type SimName } from "@learning-os/schema";

/** A small seeded generator, so the same block always plays the same run. */
export function rng(seed: number): () => number {
  let a = (Math.floor(seed) >>> 0) + 0x6d2b79f5;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The block's numbers, with the midpoint of each bound where the model gave none, and clamped to the bounds. */
export function withDefaults(sim: SimName, params: Record<string, number>): Record<string, number> {
  const spec: Record<string, readonly [number, number]> = SIM_SPECS[sim];
  const out: Record<string, number> = {};
  for (const [k, [lo, hi]] of Object.entries(spec)) {
    const v = Object.prototype.hasOwnProperty.call(params, k) ? params[k]! : k === "seed" ? 1 : (lo + hi) / 2;
    out[k] = Math.min(hi, Math.max(lo, v));
  }
  return out;
}

/** Bubble sort as a list of states, one per comparison: the array, and the two positions compared. */
export function sortingFrames(n: number, seed: number): { arr: number[]; i: number; j: number; sorted: number }[] {
  const r = rng(seed);
  const arr = Array.from({ length: Math.round(n) }, () => 1 + Math.floor(r() * 99));
  const frames = [{ arr: [...arr], i: -1, j: -1, sorted: 0 }];
  for (let end = arr.length - 1; end > 0; end--) {
    for (let i = 0; i < end; i++) {
      if (arr[i]! > arr[i + 1]!) [arr[i], arr[i + 1]] = [arr[i + 1]!, arr[i]!];
      frames.push({ arr: [...arr], i, j: i + 1, sorted: arr.length - end - 1 });
    }
  }
  frames.push({ arr: [...arr], i: -1, j: -1, sorted: arr.length });
  return frames;
}

export interface Graph {
  nodes: { x: number; y: number }[];
  edges: [number, number][];
}
/** A connected random graph on a circle: a spanning chain plus a few chords. */
export function randomGraph(n: number, seed: number): Graph {
  const r = rng(seed);
  const count = Math.round(n);
  const nodes = Array.from({ length: count }, (_, k) => ({ x: 0.5 + 0.42 * Math.cos((2 * Math.PI * k) / count), y: 0.5 + 0.42 * Math.sin((2 * Math.PI * k) / count) }));
  const edges: [number, number][] = [];
  const has = (a: number, b: number) => edges.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
  for (let k = 1; k < count; k++) edges.push([Math.floor(r() * k), k]);
  for (let k = 0; k < count; k++) {
    const b = Math.floor(r() * count);
    if (b !== k && !has(k, b)) edges.push([k, b]);
  }
  return { nodes, edges };
}
/** Breadth-first visit order from node 0, with each node's discoverer. */
export function bfsOrder(g: Graph): { node: number; from: number }[] {
  const adj: number[][] = g.nodes.map(() => []);
  for (const [a, b] of g.edges) (adj[a]!.push(b), adj[b]!.push(a));
  const seen = new Set([0]);
  const out = [{ node: 0, from: -1 }];
  for (let q = 0; q < out.length; q++) for (const nb of adj[out[q]!.node]!) if (!seen.has(nb)) (seen.add(nb), out.push({ node: nb, from: out[q]!.node }));
  return out;
}

/** An LRU cache over a skewed random access sequence: cache contents after each access and whether it hit. */
export function cacheFrames(size: number, seed: number, length = 40): { key: number; hit: boolean; cache: number[] }[] {
  const r = rng(seed);
  const cap = Math.round(size);
  const cache: number[] = [];
  const out: { key: number; hit: boolean; cache: number[] }[] = [];
  for (let k = 0; k < length; k++) {
    const key = Math.floor(r() * r() * (cap * 2 + 2));
    const at = cache.indexOf(key);
    const hit = at >= 0;
    if (hit) cache.splice(at, 1);
    else if (cache.length >= cap) cache.shift();
    cache.push(key);
    out.push({ key, hit, cache: [...cache] });
  }
  return out;
}

/** Projectile path (no drag) sampled up to landing. */
export function projectilePath(speed: number, angleDeg: number, g: number, steps = 60): { x: number; y: number; t: number }[] {
  const a = (angleDeg * Math.PI) / 180;
  const vx = speed * Math.cos(a);
  const vy = speed * Math.sin(a);
  const flight = (2 * vy) / g;
  return Array.from({ length: steps + 1 }, (_, k) => {
    const t = (flight * k) / steps;
    return { x: vx * t, y: Math.max(0, vy * t - 0.5 * g * t * t), t };
  });
}

/** Pendulum angle (degrees) at time t, small-angle solution; the period is also returned. */
export function pendulumAngle(length: number, angleDeg: number, g: number, t: number): number {
  return angleDeg * Math.cos(Math.sqrt(g / length) * t);
}
export const pendulumPeriod = (length: number, g: number): number => 2 * Math.PI * Math.sqrt(length / g);

/** Capacitor voltage while charging through a resistor. */
export const rcVoltage = (v: number, r: number, c: number, t: number): number => v * (1 - Math.exp(-t / (r * c)));
