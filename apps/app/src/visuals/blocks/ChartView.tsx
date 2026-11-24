import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis } from "recharts";
import { useMotion } from "@/lib/motion";
import type { Chart } from "./types";

/** Colour-blind-safe order, from the tokens. */
const PALETTE = ["var(--ink)", "var(--cloud)", "var(--device)", "var(--warn)", "var(--success)", "var(--danger)", "var(--ink-2)", "var(--line)"];
const TIP = { background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 8 };

/** One series per colour. Every chart also has its numbers in a table under it, for a screen reader and for anyone who wants them. */
export default function ChartView({ block }: { block: Chart }) {
  const { full } = useMotion();
  const first = block.series[0]!;
  const xs = [...new Set(block.series.flatMap((s) => s.points.map((p) => p.x)))];
  const rows = xs.map((x) => ({ x, ...Object.fromEntries(block.series.map((s) => [s.name, s.points.find((p) => p.x === x)?.y ?? null])) }));
  const axes = (
    <>
      <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" />
      <XAxis dataKey="x" stroke="var(--ink-2)" label={block.xLabel ? { value: block.xLabel, position: "insideBottom", offset: -4, fill: "var(--ink-2)" } : undefined} />
      <YAxis stroke="var(--ink-2)" label={block.yLabel ? { value: block.yLabel, angle: -90, position: "insideLeft", fill: "var(--ink-2)" } : undefined} />
      <Tooltip contentStyle={TIP} />
      {block.series.length > 1 && <Legend />}
    </>
  );

  if (block.kind === "progress") {
    const max = Math.max(...first.points.map((p) => p.y), 100);
    return (
      <div className="flex flex-col gap-3">
        {first.points.map((p) => (
          <div key={String(p.x)}>
            <div className="mb-1 flex justify-between text-small">
              <span>{String(p.x)}</span>
              <span className="font-mono text-mono text-ink-2">{p.y}</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-label={String(p.x)} aria-valuenow={p.y} aria-valuemin={0} aria-valuemax={max}>
              <div className="h-full rounded-full bg-ink" style={{ width: `${Math.min(100, (p.y / max) * 100)}%` }} />
            </div>
          </div>
        ))}
      </div>
    );
  }

  let chart;
  if (block.kind === "pie") {
    chart = (
      <PieChart>
        <Pie data={first.points.map((p) => ({ name: String(p.x), value: p.y }))} dataKey="value" nameKey="name" outerRadius="80%" isAnimationActive={full} stroke="var(--surface)">
          {first.points.map((_, i) => (
            <Cell key={i} fill={PALETTE[i % PALETTE.length]} />
          ))}
        </Pie>
        <Tooltip contentStyle={TIP} />
        <Legend />
      </PieChart>
    );
  } else if (block.kind === "bar") {
    chart = (
      <BarChart data={rows}>
        {axes}
        {block.series.map((s, i) => (
          <Bar key={s.name} dataKey={s.name} fill={PALETTE[i % PALETTE.length]} isAnimationActive={full} radius={[4, 4, 0, 0]} />
        ))}
      </BarChart>
    );
  } else if (block.kind === "area") {
    chart = (
      <AreaChart data={rows}>
        {axes}
        {block.series.map((s, i) => (
          <Area key={s.name} dataKey={s.name} stroke={PALETTE[i % PALETTE.length]} fill={PALETTE[i % PALETTE.length]} fillOpacity={0.15} isAnimationActive={full} connectNulls />
        ))}
      </AreaChart>
    );
  } else if (block.kind === "scatter") {
    chart = (
      <ScatterChart>
        <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" />
        <XAxis dataKey="x" type="number" stroke="var(--ink-2)" />
        <YAxis dataKey="y" type="number" stroke="var(--ink-2)" />
        <Tooltip contentStyle={TIP} />
        {block.series.map((s, i) => (
          <Scatter key={s.name} name={s.name} data={s.points} fill={PALETTE[i % PALETTE.length]} isAnimationActive={full} />
        ))}
        {block.series.length > 1 && <Legend />}
      </ScatterChart>
    );
  } else {
    chart = (
      <LineChart data={rows}>
        {axes}
        {block.series.map((s, i) => (
          <Line key={s.name} dataKey={s.name} stroke={PALETTE[i % PALETTE.length]} strokeWidth={2} dot={false} isAnimationActive={full} connectNulls />
        ))}
      </LineChart>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="h-[280px] w-full" role="img" aria-label={`${block.kind} chart: ${block.series.map((s) => s.name).join(", ")}`}>
        <ResponsiveContainer width="100%" height="100%">
          {chart}
        </ResponsiveContainer>
      </div>
      <details className="text-small text-ink-2">
        <summary className="cursor-pointer">Show the numbers</summary>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr>
                <th className="border-b border-line px-2 py-1">{block.xLabel ?? "x"}</th>
                {block.series.map((s) => (
                  <th key={s.name} className="border-b border-line px-2 py-1">
                    {s.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 50).map((r) => (
                <tr key={String(r.x)}>
                  <td className="border-b border-line px-2 py-1">{String(r.x)}</td>
                  {block.series.map((s) => (
                    <td key={s.name} className="border-b border-line px-2 py-1 font-mono text-mono">
                      {String((r as Record<string, unknown>)[s.name] ?? "")}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
