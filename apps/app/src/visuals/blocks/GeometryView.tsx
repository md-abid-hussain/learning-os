import { motion } from "motion/react";
import { useMemo } from "react";
import { useMotion } from "@/lib/motion";
import { angleDeg, boundsOf, dist, pointMap } from "../geometryMath";
import { fmt } from "../plotMath";
import type { GeometryB } from "./types";

const W = 560;
const H = 380;

/** Points, segments, circles, polygons and angles on a plane. Lengths and angles shown are computed from the points, not taken from the model's labels. */
export default function GeometryView({ block }: { block: GeometryB }) {
  const { full } = useMotion();
  const pts = useMemo(() => pointMap(block.objects), [block.objects]);
  const b = useMemo(() => boundsOf(block.objects, W / H), [block.objects]);
  const sx = (x: number) => ((x - b.x0) / (b.x1 - b.x0)) * W;
  const sy = (y: number) => H - ((y - b.y0) / (b.y1 - b.y0)) * H;
  const scale = W / (b.x1 - b.x0);
  const anim = (delay: number) => ({ initial: full ? { opacity: 0 } : false, animate: { opacity: 1 }, transition: { duration: 0.35, delay: full ? delay : 0 } }) as const;
  const facts: string[] = [];

  const shapes = block.objects.map((o, i) => {
    const delay = Math.min(i * 0.05, 0.6);
    if (o.shape === "polygon") {
      const ps = o.points.map((id) => pts.get(id)!);
      return (
        <motion.polygon key={o.id} {...anim(delay)} points={ps.map((p) => `${sx(p.x)},${sy(p.y)}`).join(" ")} fill="var(--cloud)" fillOpacity={0.12} stroke="var(--cloud)" strokeWidth={2} strokeLinejoin="round" />
      );
    }
    if (o.shape === "segment") {
      const p = pts.get(o.from)!;
      const q = pts.get(o.to)!;
      facts.push(`${o.label ?? `${o.from}${o.to}`}: length ${fmt(dist(p, q))}`);
      return (
        <motion.g key={o.id} {...anim(delay)}>
          <line x1={sx(p.x)} y1={sy(p.y)} x2={sx(q.x)} y2={sy(q.y)} stroke="var(--ink)" strokeWidth={2} strokeLinecap="round" />
          {o.label && <text x={(sx(p.x) + sx(q.x)) / 2} y={(sy(p.y) + sy(q.y)) / 2 - 7} textAnchor="middle" className="fill-ink-2 text-[12px]">{o.label}</text>}
        </motion.g>
      );
    }
    if (o.shape === "circle") {
      const c = pts.get(o.center)!;
      facts.push(`${o.label ?? o.id}: radius ${fmt(o.radius)}`);
      return <motion.circle key={o.id} {...anim(delay)} cx={sx(c.x)} cy={sy(c.y)} r={o.radius * scale} fill="var(--device)" fillOpacity={0.1} stroke="var(--device)" strokeWidth={2} />;
    }
    if (o.shape === "angle") {
      const a = pts.get(o.a)!, v = pts.get(o.vertex)!, c = pts.get(o.b)!;
      const deg = angleDeg(a, v, c);
      facts.push(`${o.label ?? `angle ${o.a}${o.vertex}${o.b}`}: ${fmt(deg)} degrees`);
      const r = 26;
      // Screen y is flipped, so the arc is built from screen-space directions.
      const a1 = Math.atan2(sy(a.y) - sy(v.y), sx(a.x) - sx(v.x));
      const a2 = Math.atan2(sy(c.y) - sy(v.y), sx(c.x) - sx(v.x));
      let d = a2 - a1;
      while (d > Math.PI) d -= 2 * Math.PI;
      while (d < -Math.PI) d += 2 * Math.PI;
      const mid = a1 + d / 2;
      const px = (t: number) => sx(v.x) + r * Math.cos(t);
      const py = (t: number) => sy(v.y) + r * Math.sin(t);
      const right = Math.abs(deg - 90) < 0.5;
      return (
        <motion.g key={o.id} {...anim(delay)}>
          {right ? (
            <path d={`M${px(a1)} ${py(a1)} L${sx(v.x) + (r * 0.7) * (Math.cos(a1) + Math.cos(a2))} ${sy(v.y) + (r * 0.7) * (Math.sin(a1) + Math.sin(a2))} L${px(a2)} ${py(a2)}`} fill="none" stroke="var(--warn)" strokeWidth={2} />
          ) : (
            <path d={`M${px(a1)} ${py(a1)} A${r} ${r} 0 0 ${d > 0 ? 1 : 0} ${px(a2)} ${py(a2)}`} fill="none" stroke="var(--warn)" strokeWidth={2} />
          )}
          <text x={sx(v.x) + (r + 14) * Math.cos(mid)} y={sy(v.y) + (r + 14) * Math.sin(mid) + 4} textAnchor="middle" className="fill-ink text-[12px]">{o.label ?? `${fmt(deg)}°`}</text>
        </motion.g>
      );
    }
    return null;
  });

  return (
    <div className="flex flex-col gap-2">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Geometry figure. ${facts.join(". ")}`} className="h-auto w-full rounded-lg bg-surface-2/40">
        {shapes}
        {block.objects.map((o) =>
          o.shape === "point" ? (
            <motion.g key={o.id} {...anim(0)}>
              <circle cx={sx(o.x)} cy={sy(o.y)} r={4.5} fill="var(--ink)" stroke="var(--surface)" strokeWidth={1.5} />
              <text x={sx(o.x) + 8} y={sy(o.y) - 8} className="fill-ink text-[13px] font-medium">{o.label ?? o.id.toUpperCase()}</text>
            </motion.g>
          ) : null,
        )}
      </svg>
      {facts.length > 0 && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-small text-ink-2">
          {facts.map((f) => (
            <li key={f} className="font-mono text-mono">{f}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
