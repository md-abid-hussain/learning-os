import { describe, expect, it } from "vitest";
import type { FlowBlock } from "@learning-os/schema";
import { layoutFlow, NODE_H, NODE_W } from "./flowLayout";

const block = (layout: FlowBlock["layout"], ids: string[], edges: [string, string][]): Pick<FlowBlock, "layout" | "nodes" | "edges"> => ({
  layout,
  nodes: ids.map((id) => ({ id, label: id, kind: "step" as const })),
  edges: edges.map(([from, to]) => ({ from, to })),
});

const overlap = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.abs(a.x - b.x) < NODE_W && Math.abs(a.y - b.y) < NODE_H;

describe("layoutFlow", () => {
  it("places prerequisites to the left of what builds on them", () => {
    const { nodes } = layoutFlow(block("dag", ["a", "b", "c"], [["a", "b"], ["b", "c"]]));
    const at = Object.fromEntries(nodes.map((n) => [n.id, n]));
    expect(at.a!.x).toBeLessThan(at.b!.x);
    expect(at.b!.x).toBeLessThan(at.c!.x);
  });
  it("never overlaps two nodes, in a dag or a radial map", () => {
    const ids = Array.from({ length: 14 }, (_, i) => `n${i}`);
    const edges: [string, string][] = ids.slice(1).map((id, i) => [ids[Math.floor(i / 2)]!, id]);
    for (const layout of ["dag", "tree", "radial"] as const) {
      const { nodes } = layoutFlow(block(layout, ids, edges));
      for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) expect(overlap(nodes[i]!, nodes[j]!)).toBe(false);
    }
  });
  it("is the same picture every time", () => {
    const b = block("dag", ["a", "b", "c", "d"], [["a", "b"], ["a", "c"], ["c", "d"]]);
    expect(layoutFlow(b)).toEqual(layoutFlow(b));
  });
  it("handles a single node and nodes with no edges", () => {
    expect(layoutFlow(block("dag", ["a"], [])).nodes).toHaveLength(1);
    expect(layoutFlow(block("dag", ["a", "b"], [])).nodes).toHaveLength(2);
  });
});

describe("long paths", () => {
  const chain = (n: number) => ({
    layout: "dag" as const,
    nodes: Array.from({ length: n }, (_, i) => ({ id: `u${i}`, label: `Unit ${i}`, kind: "unit" as const })),
    edges: Array.from({ length: n - 1 }, (_, i) => ({ from: `u${i}`, to: `u${i + 1}` })),
  });
  it("stay left to right while they fit, and run top to bottom once they would have to shrink", async () => {
    const { layoutFlow, MAX_LR_WIDTH } = await import("./flowLayout");
    const short = layoutFlow(chain(3));
    expect(short.direction).toBe("LR");
    const long = layoutFlow(chain(8));
    expect(long.direction).toBe("TB");
    expect(long.width).toBeLessThanOrEqual(MAX_LR_WIDTH);
    expect(long.nodes[7]!.y).toBeGreaterThan(long.nodes[0]!.y);
  });
  it("runs top to bottom when asked to, even for a short chain", async () => {
    const { layoutFlow } = await import("./flowLayout");
    expect(layoutFlow(chain(3), "TB").direction).toBe("TB");
  });
});
