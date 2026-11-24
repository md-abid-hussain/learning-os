import { motion } from "motion/react";
import { useId, useMemo, useState } from "react";
import { useMotion } from "@/lib/motion";
import { autoYRange, fmt, niceTicks, samplePlot, valueAt } from "../plotMath";
import type { PlotB } from "./types";

const W = 640;
const H = 380;
const M = { l: 48, r: 16, t: 14, b: 38 };
/** Colour-blind-safe order from the tokens; each function also has a dash pattern so colour is never the only cue. */
const COLOURS = ["var(--cloud)", "var(--device)", "var(--warn)", "var(--danger)", "var(--ink)", "var(--success)"];
const DASH = ["", "7 4", "2 4", "10 3 2 3", "", "7 4"];

export default function PlotView({ block }: { block: PlotB }) {
  const { full } = useMotion();
  const id = useId().replace(/\W/g, "");
  const [hover, setHover] = useState<number | null>(null);
  const xa = block.x;
  const series = useMemo(() => samplePlot(block.functions, xa.min, xa.max, block.y), [block.functions, block.y, xa.min, xa.max]);
  const ya = useMemo(() => block.y ?? autoYRange(series), [block.y, series]);
  const sx = (v: number) => M.l + ((v - xa.min) / (xa.max - xa.min)) * (W - M.l - M.r);
  const sy = (v: number) => H - M.b - ((v - ya.min) / (ya.max - ya.min)) * (H - M.t - M.b);
  const xt = niceTicks(xa.min, xa.max);
  const yt = niceTicks(ya.min, ya.max, 5);
  const range = ya.max - ya.min;
  const path = (pts: { x: number; y: number }[]) => pts.map((p, i) => `${i ? "L" : "M"}${sx(p.x).toFixed(1)} ${sy(Math.max(ya.min - range, Math.min(ya.max + range, p.y))).toFixed(1)}`).join("");
  const readout = hover === null ? null : block.functions.map((f) => valueAt(f.expr, hover));

  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    setHover(px < M.l || px > W - M.r ? null : xa.min + ((px - M.l) / (W - M.l - M.r)) * (xa.max - xa.min));
  };
  const key = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const step = (xa.max - xa.min) / 40;
    setHover((h) => Math.min(xa.max, Math.max(xa.min, (h ?? (xa.min + xa.max) / 2) + (e.key === "ArrowRight" ? step : -step))));
  };

  return (
    <div className="flex flex-col gap-3">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        tabIndex={0}
        aria-label={`Plot of ${block.functions.map((f) => f.label ?? f.expr).join(", ")} for x from ${fmt(xa.min)} to ${fmt(xa.max)}. Arrow keys read values.`}
        className="h-auto w-full touch-pan-y rounded-lg bg-surface-2/40 outline-offset-2 focus-visible:outline-2 focus-visible:outline-cloud"
        onPointerMove={move}
        onPointerLeave={() => setHover(null)}
        onBlur={() => setHover(null)}
        onKeyDown={key}
      >
        <defs>
          <clipPath id={`${id}c`}>
            <rect x={M.l} y={M.t} width={W - M.l - M.r} height={H - M.t - M.b} />
          </clipPath>
        </defs>
        {xt.map((t) => (
          <g key={`x${t}`}>
            <line x1={sx(t)} x2={sx(t)} y1={M.t} y2={H - M.b} stroke="var(--line)" strokeDasharray="3 3" />
            <text x={sx(t)} y={H - M.b + 16} textAnchor="middle" className="fill-ink-2 text-[11px]">{fmt(t)}</text>
          </g>
        ))}
        {yt.map((t) => (
          <g key={`y${t}`}>
            <line x1={M.l} x2={W - M.r} y1={sy(t)} y2={sy(t)} stroke="var(--line)" strokeDasharray="3 3" />
            <text x={M.l - 6} y={sy(t) + 4} textAnchor="end" className="fill-ink-2 text-[11px]">{fmt(t)}</text>
          </g>
        ))}
        {xa.min <= 0 && xa.max >= 0 && <line x1={sx(0)} x2={sx(0)} y1={M.t} y2={H - M.b} stroke="var(--ink-2)" />}
        {ya.min <= 0 && ya.max >= 0 && <line x1={M.l} x2={W - M.r} y1={sy(0)} y2={sy(0)} stroke="var(--ink-2)" />}
        {xa.label && <text x={(M.l + W - M.r) / 2} y={H - 4} textAnchor="middle" className="fill-ink-2 text-[11px]">{xa.label}</text>}
        {block.y?.label && <text transform={`translate(12 ${(M.t + H - M.b) / 2}) rotate(-90)`} textAnchor="middle" className="fill-ink-2 text-[11px]">{block.y.label}</text>}
        <g clipPath={`url(#${id}c)`}>
          {series.map((s, i) =>
            s.segments.map((seg, j) => (
              <motion.path
                key={`${i}-${j}`}
                d={path(seg)}
                fill="none"
                stroke={COLOURS[i % COLOURS.length]}
                strokeWidth={2.25}
                strokeDasharray={DASH[i % DASH.length] || undefined}
                strokeLinecap="round"
                strokeLinejoin="round"
                initial={full ? { pathLength: 0, opacity: 0.4 } : false}
                animate={{ pathLength: 1, opacity: 1 }}
                transition={{ duration: 0.6, ease: [0.2, 0.8, 0.2, 1] }}
              />
            )),
          )}
        </g>
        {hover !== null && readout && (
          <g pointerEvents="none">
            <line x1={sx(hover)} x2={sx(hover)} y1={M.t} y2={H - M.b} stroke="var(--ink-2)" />
            {readout.map((y, i) => y !== null && sy(y) >= M.t && sy(y) <= H - M.b && <circle key={i} cx={sx(hover)} cy={sy(y)} r={4} fill={COLOURS[i % COLOURS.length]} stroke="var(--surface)" strokeWidth={1.5} />)}
          </g>
        )}
      </svg>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-small" aria-live="polite">
        {block.functions.map((f, i) => (
          <li key={i} className="flex items-center gap-2">
            <svg width="22" height="8" aria-hidden="true">
              <line x1="0" x2="22" y1="4" y2="4" stroke={COLOURS[i % COLOURS.length]} strokeWidth="2.5" strokeDasharray={DASH[i % DASH.length] || undefined} />
            </svg>
            <span className="font-mono text-mono">{f.label ?? `y = ${f.expr}`}</span>
            {readout && <span className="font-mono text-mono text-ink-2">{readout[i] === null ? "undefined" : `${fmt(hover!)} → ${fmt(readout[i]!)}`}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
