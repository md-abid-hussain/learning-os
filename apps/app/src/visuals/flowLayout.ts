import dagre from "@dagrejs/dagre";
import type { FlowBlock } from "@learning-os/schema";

export const NODE_W = 184;
export const NODE_H = 56;

export interface PlacedNode {
  id: string;
  x: number;
  y: number;
}

/**
 * Where each node of a flow block sits. dagre lays out a directed graph left to right (dag and tree) in code, so the model
 * only says what connects to what; the same block always draws the same picture. A radial block is laid on a circle
 * around its first node. Pure, so it runs in tests and could move to a worker for large graphs.
 */
export type FlowDirection = "LR" | "TB";
/** Wider than this left to right and the picture has to shrink until its text is unreadable, so it is laid out top to bottom instead. */
export const MAX_LR_WIDTH = 760;

export function layoutFlow(block: Pick<FlowBlock, "layout" | "nodes" | "edges">, force?: FlowDirection): { nodes: PlacedNode[]; width: number; height: number; direction: FlowDirection } {
  if (block.layout === "radial") {
    const [center, ...rest] = block.nodes;
    const radius = Math.max(220, rest.length * 34);
    const placed: PlacedNode[] = [{ id: center!.id, x: radius, y: radius }];
    rest.forEach((n, i) => {
      const a = (2 * Math.PI * i) / Math.max(1, rest.length) - Math.PI / 2;
      placed.push({ id: n.id, x: radius + radius * Math.cos(a), y: radius + radius * Math.sin(a) });
    });
    return { nodes: placed, width: radius * 2 + NODE_W, height: radius * 2 + NODE_H, direction: "LR" };
  }
  const place = (rankdir: FlowDirection) => {
    const g = new dagre.graphlib.Graph();
    g.setGraph({ rankdir, nodesep: 28, ranksep: rankdir === "LR" ? 64 : 40, marginx: 8, marginy: 8 });
    g.setDefaultEdgeLabel(() => ({}));
    for (const n of block.nodes) g.setNode(n.id, { width: NODE_W, height: NODE_H });
    for (const e of block.edges) g.setEdge(e.from, e.to);
    dagre.layout(g);
    const nodes = block.nodes.map((n) => {
      const p = g.node(n.id);
      return { id: n.id, x: p.x - NODE_W / 2, y: p.y - NODE_H / 2 };
    });
    const graph = g.graph();
    return { nodes, width: graph.width ?? 0, height: graph.height ?? 0, direction: rankdir };
  };
  if (force) return place(force);
  const across = place("LR");
  return across.width > MAX_LR_WIDTH ? place("TB") : across;
}
