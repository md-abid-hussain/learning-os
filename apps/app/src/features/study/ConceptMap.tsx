import { LEVEL_NAMES, type MasteryLevel } from "@learning-os/learner-model";
import { useMemo } from "react";
import { Link } from "react-router";
import { useTitle } from "@/lib/useTitle";
import { cn } from "@/lib/utils";
import { layoutMap, NODE_H, NODE_W } from "./lib/conceptMap";
import { conceptRows } from "./lib/overview";
import { learnPath } from "./lib/paths";
import { usePack } from "./PackLayout";
import { boxLabelSize } from "@/visuals/labels";

/** How a node looks at each mastery level (approved ConceptMap): the border darkens, then the fill, then it inverts at Mastered. */
const NODE_STYLE: Record<MasteryLevel, string> = {
  0: "border-line bg-surface text-ink-2",
  1: "border-line bg-surface text-ink",
  2: "border-ink-2 bg-surface text-ink",
  3: "border-ink-2 bg-surface-2 text-ink",
  4: "border-ink bg-ink text-paper",
};

/** Four short bars filled to the level; on a Mastered node they turn the inverted colour. */
function Bars({ level, size, inverted = false }: { level: MasteryLevel; size: "node" | "legend"; inverted?: boolean }) {
  return (
    <span aria-hidden="true" className="flex gap-[3px]">
      {[1, 2, 3, 4].map((i) => (
        <span key={i} className={cn("h-[3px] rounded-[2px]", size === "node" ? "w-3.5" : "w-3", i <= level ? (inverted ? "bg-paper" : "bg-ink") : inverted ? "bg-paper/30" : "bg-surface-2")} />
      ))}
    </span>
  );
}

/**
 * The concept map (approved ConceptMap): columns by depth, what a concept builds on to its left, each node shaded by the
 * learner's mastery and opening the concept. Plain arithmetic on the pack and the local study log, so it draws the same offline.
 */
export function Component() {
  const { pack, base, state, courseTitle } = usePack();
  useTitle(pack.title, courseTitle);
  const rows = useMemo(() => conceptRows(pack, state, Date.now()), [pack, state]);
  const map = useMemo(() => layoutMap(rows), [rows]);

  return (
    <div className="mx-auto flex w-full max-w-[1040px] flex-col gap-5">
      <header className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-1">
          <h1 className="text-h1 font-semibold tracking-[-0.02em]">Concept map</h1>
          <p className="text-small text-ink-2">What builds on what in {pack.title}. Select a concept to read it.</p>
        </div>
        <ul aria-label="Mastery levels" className="flex flex-wrap gap-x-4 gap-y-1.5 pb-0.5">
          {([0, 1, 2, 3, 4] as const).map((level) => (
            <li key={level} className="flex items-center gap-[7px] whitespace-nowrap text-caption text-ink-2">
              <Bars level={level} size="legend" />
              {LEVEL_NAMES[level]}
            </li>
          ))}
        </ul>
      </header>

      <div className="overflow-auto rounded-[12px] border border-line bg-surface py-4">
        <div role="group" aria-label={`Concept map of ${pack.title}`} className="relative mx-auto" style={{ width: map.width, height: map.height }}>
          <svg aria-hidden="true" width={map.width} height={map.height} className="absolute inset-0 overflow-visible fill-none stroke-ink-2" strokeWidth={1.25} strokeLinecap="round" strokeLinejoin="round">
            {map.edges.map((e) => {
              const to = map.nodes.find((n) => n.id === e.to)!;
              const x2 = to.x;
              const y2 = to.y + NODE_H / 2;
              return (
                <g key={`${e.from}>${e.to}`}>
                  <path d={e.d} />
                  <path d={`M${x2 - 6} ${y2 - 4} L${x2} ${y2} L${x2 - 6} ${y2 + 4}`} />
                </g>
              );
            })}
          </svg>
          {map.nodes.map((n) => (
            <Link
              key={n.id}
              to={learnPath(base, n.id)}
              aria-label={`${n.title}, ${LEVEL_NAMES[n.level]}`}
              className={cn("absolute box-border flex flex-col justify-center gap-1.5 rounded-[8px] border px-3 hover:border-ink", NODE_STYLE[n.level])}
              style={{ left: n.x, top: n.y, width: NODE_W, height: NODE_H }}
            >
              <span className={cn("line-clamp-2 leading-4 font-medium", boxLabelSize(n.title))}>{n.title}</span>
              <Bars level={n.level} size="node" inverted={n.level === 4} />
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
