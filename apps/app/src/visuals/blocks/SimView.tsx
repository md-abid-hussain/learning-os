import { SIM_SPECS, type SimName } from "@learning-os/schema";
import { Pause, Play } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMotion } from "@/lib/motion";
import { fmt } from "../plotMath";
import { bfsOrder, cacheFrames, pendulumAngle, pendulumPeriod, projectilePath, randomGraph, rcVoltage, sortingFrames, withDefaults } from "../simLogic";
import type { SimB } from "./types";

const W = 560;
const H = 260;
const LABEL: Record<string, string> = { n: "Items", seed: "Run", nodes: "Nodes", speed: "Speed", angle: "Angle", gravity: "Gravity", length: "Length", resistance: "Resistance", capacitance: "Capacitance", voltage: "Voltage", size: "Cache size" };

/** Runs only while it is on screen and not paused; with reduced motion it shows the end state and a slider. */
function useClock(durationS: number, loop: boolean) {
  const { full } = useMotion();
  const ref = useRef<HTMLDivElement>(null);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setVisible(e!.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!full || !playing || !visible) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.max(0, now - last) / 1000; // a frame timestamp can precede `last`
      last = now;
      setT((v) => (v + dt >= durationS ? (loop ? 0 : durationS) : Math.max(0, v + dt)));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [full, playing, visible, durationS, loop]);
  useEffect(() => setT(full ? 0 : durationS), [durationS, full]);
  return { ref, t, setT, playing, setPlaying, full };
}

export default function SimView({ block }: { block: SimB }) {
  const sim = block.sim as SimName;
  const [params, setParams] = useState(() => withDefaults(sim, block.params));
  const spec: Record<string, readonly [number, number]> = SIM_SPECS[sim];
  const set = (k: string, v: number) => setParams((p) => ({ ...p, [k]: v }));
  return (
    <div className="flex flex-col gap-3">
      <Body sim={sim} p={params} />
      <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
        {Object.entries(spec).map(([k, [lo, hi]]) => {
          const log = hi / lo > 1000;
          const val = params[k]!;
          return (
            <label key={k} className="flex items-center gap-3 text-small">
              <span className="w-24 shrink-0 text-ink-2">{LABEL[k] ?? k}</span>
              <input
                type="range"
                className="h-6 min-w-0 flex-1 accent-[var(--cloud)]"
                min={log ? Math.log10(lo) : lo}
                max={log ? Math.log10(hi) : hi}
                step={log ? 0.01 : k === "seed" || Number.isInteger(lo) && Number.isInteger(hi) ? 1 : (hi - lo) / 100}
                value={log ? Math.log10(val) : val}
                onChange={(e) => set(k, log ? 10 ** Number(e.target.value) : Number(e.target.value))}
                aria-label={LABEL[k] ?? k}
                aria-valuetext={fmt(val)}
              />
              <span className="w-16 text-right font-mono text-mono text-ink-2">{fmt(val)}</span>
            </label>
          );
        })}
      </div>
    </div>
  );
}

function Controls({ playing, setPlaying, full }: { playing: boolean; setPlaying: (f: (p: boolean) => boolean) => void; full: boolean }) {
  if (!full) return null;
  return (
    <button type="button" onClick={() => setPlaying((p) => !p)} aria-label={playing ? "Pause" : "Play"} className="absolute right-2 top-2 flex size-8 items-center justify-center rounded-full border border-line bg-surface text-ink-2 hover:bg-surface-2">
      {playing ? <Pause aria-hidden="true" className="size-4" /> : <Play aria-hidden="true" className="size-4" />}
    </button>
  );
}

function Stage({ clock, label, children, note }: { clock: ReturnType<typeof useClock>; label: string; children: React.ReactNode; note?: string }) {
  return (
    <div ref={clock.ref} className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} className="h-auto w-full rounded-lg bg-surface-2/40">
        {children}
      </svg>
      <Controls playing={clock.playing} setPlaying={clock.setPlaying} full={clock.full} />
      {note && <p className="mt-1 font-mono text-mono text-ink-2" aria-live="off">{note}</p>}
    </div>
  );
}

function Body({ sim, p }: { sim: SimName; p: Record<string, number> }) {
  switch (sim) {
    case "projectile":
      return <Projectile p={p} />;
    case "pendulum":
      return <Pendulum p={p} />;
    case "rc-circuit":
      return <RC p={p} />;
    case "sorting":
      return <Sorting p={p} />;
    case "graph-search":
      return <GraphSearch p={p} />;
    case "cache":
      return <Cache p={p} />;
  }
}

function Projectile({ p }: { p: Record<string, number> }) {
  const path = useMemo(() => projectilePath(p.speed!, p.angle!, p.gravity!), [p.speed, p.angle, p.gravity]);
  const flight = path.at(-1)!.t;
  const clock = useClock(flight + 0.6, true);
  const range = Math.max(...path.map((q) => q.x), 1);
  const top = Math.max(...path.map((q) => q.y), 1);
  const s = Math.min((W - 60) / range, (H - 50) / top);
  const px = (x: number) => 30 + x * s;
  const py = (y: number) => H - 20 - y * s;
  const cur = path.reduce((a, q) => (Math.abs(q.t - Math.min(clock.t, flight)) < Math.abs(a.t - Math.min(clock.t, flight)) ? q : a), path[0]!);
  return (
    <Stage clock={clock} label={`Projectile launched at ${fmt(p.speed!)} metres per second and ${fmt(p.angle!)} degrees`} note={`range ${fmt(range)} m · peak ${fmt(top)} m · flight ${fmt(flight)} s`}>
      <line x1={20} x2={W - 10} y1={H - 20} y2={H - 20} stroke="var(--ink-2)" />
      <polyline points={path.map((q) => `${px(q.x)},${py(q.y)}`).join(" ")} fill="none" stroke="var(--line)" strokeWidth={2} strokeDasharray="4 4" />
      <circle cx={px(cur.x)} cy={py(cur.y)} r={7} fill="var(--cloud)" />
    </Stage>
  );
}

function Pendulum({ p }: { p: Record<string, number> }) {
  const period = pendulumPeriod(p.length!, p.gravity!);
  const clock = useClock(period, true);
  const a = (pendulumAngle(p.length!, p.angle!, p.gravity!, clock.t) * Math.PI) / 180;
  const L = 190;
  const ox = W / 2;
  const oy = 20;
  return (
    <Stage clock={clock} label={`Pendulum of length ${fmt(p.length!)} metres released at ${fmt(p.angle!)} degrees`} note={`period ${fmt(period)} s (small-angle)`}>
      <line x1={ox - 60} x2={ox + 60} y1={oy} y2={oy} stroke="var(--ink-2)" strokeWidth={3} />
      <line x1={ox} y1={oy} x2={ox + L * Math.sin(a)} y2={oy + L * Math.cos(a)} stroke="var(--ink)" strokeWidth={2} />
      <circle cx={ox + L * Math.sin(a)} cy={oy + L * Math.cos(a)} r={14} fill="var(--device)" />
    </Stage>
  );
}

function RC({ p }: { p: Record<string, number> }) {
  const tau = p.resistance! * p.capacitance!;
  const clock = useClock(5 * tau, true);
  const x = (t: number) => 40 + (t / (5 * tau)) * (W - 60);
  const y = (v: number) => H - 24 - (v / p.voltage!) * (H - 50);
  const pts = Array.from({ length: 51 }, (_, k) => `${x((5 * tau * k) / 50)},${y(rcVoltage(p.voltage!, p.resistance!, p.capacitance!, (5 * tau * k) / 50))}`).join(" ");
  const v = rcVoltage(p.voltage!, p.resistance!, p.capacitance!, clock.t);
  return (
    <Stage clock={clock} label="Capacitor voltage while charging through a resistor" note={`τ = RC = ${fmt(tau)} s · now ${fmt(v)} V of ${fmt(p.voltage!)} V`}>
      <line x1={40} x2={W - 20} y1={H - 24} y2={H - 24} stroke="var(--ink-2)" />
      <line x1={40} x2={40} y1={16} y2={H - 24} stroke="var(--ink-2)" />
      <line x1={x(tau)} x2={x(tau)} y1={16} y2={H - 24} stroke="var(--line)" strokeDasharray="3 3" />
      <text x={x(tau) + 4} y={28} className="fill-ink-2 text-[11px]">τ</text>
      <polyline points={pts} fill="none" stroke="var(--cloud)" strokeWidth={2.25} />
      <circle cx={x(clock.t)} cy={y(v)} r={6} fill="var(--warn)" />
    </Stage>
  );
}

function Sorting({ p }: { p: Record<string, number> }) {
  const frames = useMemo(() => sortingFrames(p.n!, p.seed!), [p.n, p.seed]);
  const clock = useClock(frames.length * 0.08, true);
  const f = frames[Math.min(frames.length - 1, Math.floor(clock.t / 0.08))]!;
  const bw = (W - 40) / f.arr.length;
  return (
    <Stage clock={clock} label="Bubble sort" note={f.sorted === f.arr.length ? "sorted" : f.i < 0 ? "starting" : `comparing positions ${f.i + 1} and ${f.j + 1}`}>
      {f.arr.map((v, k) => (
        <rect key={k} x={20 + k * bw + 1} y={H - 10 - (v / 100) * (H - 30)} width={Math.max(2, bw - 2)} height={(v / 100) * (H - 30)} rx={2} fill={k === f.i || k === f.j ? "var(--warn)" : k >= f.arr.length - f.sorted ? "var(--success)" : "var(--cloud)"} />
      ))}
    </Stage>
  );
}

function GraphSearch({ p }: { p: Record<string, number> }) {
  const g = useMemo(() => randomGraph(p.nodes!, p.seed!), [p.nodes, p.seed]);
  const order = useMemo(() => bfsOrder(g), [g]);
  const clock = useClock((order.length + 1) * 0.6, true);
  const visited = Math.min(order.length, Math.floor(clock.t / 0.6) + 1);
  const seen = new Map(order.slice(0, visited).map((o, k) => [o.node, k]));
  return (
    <Stage clock={clock} label="Breadth-first search from node 1" note={`visited ${visited} of ${order.length}: ${order.slice(0, visited).map((o) => o.node + 1).join(" → ")}`}>
      {g.edges.map(([a, b], k) => {
        const on = order.slice(0, visited).some((o) => (o.node === a && o.from === b) || (o.node === b && o.from === a));
        return <line key={k} x1={g.nodes[a]!.x * W} y1={g.nodes[a]!.y * H} x2={g.nodes[b]!.x * W} y2={g.nodes[b]!.y * H} stroke={on ? "var(--cloud)" : "var(--line)"} strokeWidth={on ? 3 : 1.5} />;
      })}
      {g.nodes.map((n, k) => (
        <g key={k}>
          <circle cx={n.x * W} cy={n.y * H} r={14} fill={seen.has(k) ? "var(--cloud)" : "var(--surface)"} stroke="var(--ink-2)" />
          <text x={n.x * W} y={n.y * H + 4} textAnchor="middle" className={seen.has(k) ? "fill-paper text-[12px]" : "fill-ink text-[12px]"}>{k + 1}</text>
        </g>
      ))}
    </Stage>
  );
}

function Cache({ p }: { p: Record<string, number> }) {
  const frames = useMemo(() => cacheFrames(p.size!, p.seed!), [p.size, p.seed]);
  const clock = useClock(frames.length * 0.5, true);
  const i = Math.min(frames.length - 1, Math.floor(clock.t / 0.5));
  const f = frames[i]!;
  const hits = frames.slice(0, i + 1).filter((x) => x.hit).length;
  const cap = Math.round(p.size!);
  const cell = Math.min(46, (W - 40) / cap);
  return (
    <Stage clock={clock} label="Least-recently-used cache" note={`access ${f.key} → ${f.hit ? "hit" : "miss"} · hit rate ${Math.round((hits / (i + 1)) * 100)}%`}>
      {Array.from({ length: cap }, (_, k) => (
        <g key={k}>
          <rect x={20 + k * cell} y={90} width={cell - 4} height={cell - 4} rx={6} fill={f.cache[k] === f.key ? (f.hit ? "var(--success)" : "var(--warn)") : "var(--surface)"} stroke="var(--ink-2)" />
          <text x={20 + k * cell + (cell - 4) / 2} y={90 + (cell - 4) / 2 + 4} textAnchor="middle" className={f.cache[k] === f.key ? "fill-paper text-[12px]" : "fill-ink text-[12px]"}>{f.cache[k] ?? ""}</text>
        </g>
      ))}
      <text x={20} y={70} className="fill-ink-2 text-[12px]">oldest → newest</text>
    </Stage>
  );
}

