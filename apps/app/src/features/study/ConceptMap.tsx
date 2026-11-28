import { LEVEL_NAMES } from "@learning-os/learner-model";
import { useMemo } from "react";
import { useNavigate } from "react-router";
import { Reveal } from "@/components/fx";
import { ShimmerLines } from "@/components/fx";
import { useTitle } from "@/lib/useTitle";
import { Suspense, lazy } from "react";
import type { FlowBlock } from "@learning-os/schema";
import { conceptRows } from "./lib/overview";
import { learnPath } from "./lib/paths";
import { usePack } from "./PackLayout";

/**
 * The concept map: the unit's concepts joined by prerequisite links and shaded by the learner's mastery. Everything comes from
 * the pack and the local study log, so it draws the same offline. (P5a renders this through the shared flow block.)
 */
const FlowView = lazy(() => import("@/visuals/blocks/FlowView"));

export function Component() {
  const { pack, base, state } = usePack();
  useTitle(pack.title, usePack().courseTitle);
  const navigate = useNavigate();
  const rows = useMemo(() => conceptRows(pack, state, Date.now()), [pack, state]);
  // The prerequisite graph as a flow block, drawn by the shared renderer; mastery shading comes from the learner model.
  const block = useMemo<FlowBlock>(
    () => ({
      type: "flow",
      layout: "dag",
      nodes: rows.map((r) => ({ id: r.concept.id, label: r.concept.title, kind: "concept" as const })),
      edges: rows.flatMap((r) => r.concept.prerequisites.filter((p) => rows.some((x) => x.concept.id === p)).map((p) => ({ from: p, to: r.concept.id }))),
    }),
    [rows],
  );
  const levels = useMemo(() => Object.fromEntries(rows.map((r) => [r.concept.id, r.mastery.level])), [rows]);

  return (
    <div className="flex flex-col gap-5">
      <Reveal as="header" className="flex flex-col gap-1">
        <h1 className="text-h2 font-semibold">Map</h1>
        <p className="text-body text-ink-2">What builds on what in {pack.title}. Select a concept to read it.</p>
      </Reveal>
      <ul className="flex flex-wrap gap-x-4 gap-y-2" aria-label="Mastery levels">
        {([0, 1, 2, 3, 4] as const).map((level) => (
          <li key={level} className="flex items-center gap-2 text-small">
            <span aria-hidden="true" className={["bg-surface", "bg-cloud-soft", "bg-device-soft", "bg-device", "bg-ink"][level] + " size-3.5 rounded border border-ink-2"} />
            {LEVEL_NAMES[level]}
          </li>
        ))}
      </ul>
      <Suspense fallback={<ShimmerLines lines={4} />}>
        <FlowView block={block} levels={levels} height={600} onOpen={(id) => navigate(learnPath(base, id))} />
      </Suspense>
    </div>
  );
}
