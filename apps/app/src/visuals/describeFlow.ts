import type { FlowBlock } from "@learning-os/schema";

/**
 * A diagram as sentences, for people who cannot see its arrows: each link as "<from> leads to <to>" (with the arrow's label),
 * then any step that has no link. The drawing itself exposes only its steps, not how they connect.
 */
export function describeFlow(block: Pick<FlowBlock, "nodes" | "edges">): string[] {
  const label = new Map(block.nodes.map((n) => [n.id, n.label]));
  const linked = new Set<string>();
  const lines = block.edges.flatMap((e) => {
    const from = label.get(e.from);
    const to = label.get(e.to);
    if (!from || !to) return [];
    linked.add(e.from);
    linked.add(e.to);
    return [`${from} leads to ${to}${e.label ? ` (${e.label})` : ""}.`];
  });
  const alone = block.nodes.filter((n) => !linked.has(n.id)).map((n) => `${n.label} is not linked to the others.`);
  return [...lines, ...alone];
}
