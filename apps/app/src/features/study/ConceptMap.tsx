import { LEVEL_NAMES, type MasteryLevel } from "@learning-os/learner-model";
import { useMemo } from "react";
import { useNavigate } from "react-router";
import { Reveal } from "@/components/fx";
import { useMotion } from "@/lib/motion";
import { useTitle } from "@/lib/useTitle";
import { layoutMap, NODE_H, NODE_W, wrapTitle } from "./lib/conceptMap";
import { conceptRows } from "./lib/overview";
import { learnPath } from "./lib/paths";
import { usePack } from "./PackLayout";

/** Mastery level to the node's fill and text, from the tokens (never colour alone: each node also carries its level in words). */
const FILL: Record<MasteryLevel, { fill: string; text: string }> = {
  0: { fill: "var(--surface-2)", text: "var(--ink-2)" },
  1: { fill: "var(--cloud-soft)", text: "var(--cloud)" },
  2: { fill: "var(--device-soft)", text: "var(--device)" },
  3: { fill: "var(--device)", text: "var(--paper)" },
  4: { fill: "var(--ink)", text: "var(--paper)" },
};

/**
 * The concept map: the unit's concepts joined by prerequisite links and shaded by the learner's mastery. Everything comes from
 * the pack and the local study log, so it draws the same offline. (P5a renders this through the shared flow block.)
 */
export function Component() {
  const { pack, base, state } = usePack();
  useTitle(`Map · ${pack.title}`);
  const { full } = useMotion();
  const navigate = useNavigate();
  const rows = useMemo(() => conceptRows(pack, state, Date.now()), [pack, state]);
  const layout = useMemo(() => layoutMap(rows), [rows]);
  const byId = new Map(rows.map((r) => [r.concept.id, r]));

  return (
    <div className="flex flex-col gap-5">
      <Reveal as="header" className="flex flex-col gap-1">
        <h1 className="font-serif text-h2">Map</h1>
        <p className="text-body text-ink-2">What builds on what in {pack.title}. Select a concept to read it.</p>
      </Reveal>

      <ul className="flex flex-wrap gap-x-4 gap-y-2" aria-label="Mastery levels">
        {([0, 1, 2, 3, 4] as const).map((level) => (
          <li key={level} className="flex items-center gap-2 text-small">
            <span aria-hidden="true" className="size-3.5 rounded border border-line" style={{ background: FILL[level].fill }} />
            {LEVEL_NAMES[level]}
          </li>
        ))}
      </ul>

      <div className="overflow-auto rounded-card border border-line bg-surface p-4">
        <svg width={layout.width} height={layout.height} viewBox={`0 0 ${layout.width} ${layout.height}`} role="group" aria-label={`Concept map of ${pack.title}`} className="max-w-none">
          {layout.edges.map((e) => (
            <path key={`${e.from}-${e.to}`} d={e.d} fill="none" stroke="var(--line)" strokeWidth={2} />
          ))}
          {layout.nodes.map((n, i) => {
            const row = byId.get(n.id)!;
            const [a, b] = wrapTitle(n.title);
            const c = FILL[n.level];
            return (
              <g
                key={n.id}
                tabIndex={0}
                role="link"
                aria-label={`${n.title}, ${LEVEL_NAMES[n.level]}. Open`}
                onClick={() => navigate(learnPath(base, n.id))}
                onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), navigate(learnPath(base, n.id)))}
                className="cursor-pointer outline-none [&:focus-visible>rect]:stroke-[3] [&:focus-visible>rect]:stroke-[var(--ink)]"
                style={full ? { animation: `map-in 420ms ${Math.min(i * 40, 400)}ms both var(--ease-out)` } : undefined}
              >
                <rect x={n.x} y={n.y} width={NODE_W} height={NODE_H} rx={10} fill={c.fill} stroke="var(--line)" />
                <text x={n.x + NODE_W / 2} y={n.y + (b ? 18 : 27)} textAnchor="middle" fontSize={13} fontWeight={600} fill={c.text}>
                  {a}
                </text>
                {b && (
                  <text x={n.x + NODE_W / 2} y={n.y + 34} textAnchor="middle" fontSize={13} fontWeight={600} fill={c.text}>
                    {b}
                  </text>
                )}
                <title>{`${row.concept.title} · ${row.mastery.levelName}`}</title>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
