import "@xyflow/react/dist/style.css";
import { Handle, MarkerType, Position, ReactFlow, type Edge, type Node, type NodeProps } from "@xyflow/react";
import type { FlowBlock } from "@learning-os/schema";
import { useMemo, useRef } from "react";
import { useMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { layoutFlow, NODE_H, NODE_W } from "../flowLayout";
import { boxLabelSize } from "../labels";

/** What the app knows about a node that the model does not say: the learner's mastery level (0 to 4) of a concept or unit. */
export type NodeLevels = Readonly<Record<string, 0 | 1 | 2 | 3 | 4>>;

interface FlowNodeData extends Record<string, unknown> {
  label: string;
  kind: FlowBlock["nodes"][number]["kind"];
  detail?: string;
  level?: 0 | 1 | 2 | 3 | 4;
  clickable: boolean;
  vertical: boolean;
}

const LEVEL_STYLE = {
  0: "border-ink-2 bg-surface text-ink",
  1: "bg-cloud-soft text-cloud",
  2: "bg-device-soft text-device",
  3: "bg-device text-paper",
  4: "bg-ink text-paper",
} as const;

function FlowNode({ data }: NodeProps<Node<FlowNodeData>>) {
  const shape = data.kind === "decision" ? "rounded-[24px]" : data.kind === "start" || data.kind === "end" ? "rounded-full" : "rounded-control";
  return (
    <div
      title={data.detail}
      style={{ width: NODE_W, minHeight: NODE_H }}
      className={cn(
        "flex items-center justify-center border border-line px-3 py-2 text-center font-medium leading-4 shadow-card",
        boxLabelSize(data.label),
        shape,
        data.level !== undefined ? LEVEL_STYLE[data.level] : data.kind === "unit" ? "bg-cloud-soft text-cloud" : "bg-surface text-ink",
        data.clickable && "cursor-pointer",
      )}
    >
      <Handle type="target" position={data.vertical ? Position.Top : Position.Left} className="!size-1.5 !border-0 !bg-ink-2" isConnectable={false} />
      <span className="line-clamp-3">{data.label}</span>
      <Handle type="source" position={data.vertical ? Position.Bottom : Position.Right} className="!size-1.5 !border-0 !bg-ink-2" isConnectable={false} />
    </div>
  );
}

const nodeTypes = { flow: FlowNode };

/**
 * A flow block drawn with React Flow, laid out by dagre in code. Nodes are focusable and labelled; a node with a `link`
 * (or when `onOpen` is given) opens on click or Enter. Mastery shading comes from `levels`, never from the model.
 */
export default function FlowView({ block, levels, onOpen, height, direction }: { block: FlowBlock; levels?: NodeLevels; onOpen?: (id: string, unitId?: string) => void; height?: number; direction?: "LR" | "TB" }) {
  const { full } = useMotion();
  const { nodes, edges, size } = useMemo(() => {
    const placed = layoutFlow(block, direction);
    const byId = new Map(block.nodes.map((n) => [n.id, n]));
    const ns: Node<FlowNodeData>[] = placed.nodes.map((p) => {
      const n = byId.get(p.id)!;
      return {
        id: n.id,
        type: "flow",
        position: { x: p.x, y: p.y },
        data: { label: n.label, kind: n.kind, detail: n.detail, level: levels?.[n.id], clickable: Boolean(onOpen || n.link), vertical: placed.direction === "TB" },
        ariaLabel: `${n.label}${levels?.[n.id] !== undefined ? `, level ${levels[n.id]} of 4` : ""}`,
        draggable: false,
        connectable: false,
      };
    });
    const es: Edge[] = block.edges.map((e, i) => ({
      id: `${e.from}-${e.to}-${i}`,
      source: e.from,
      target: e.to,
      label: e.label,
      type: "smoothstep",
      animated: full,
      markerEnd: { type: MarkerType.ArrowClosed, color: "var(--ink-2)" },
      style: { stroke: "var(--ink-2)", strokeWidth: 2 },
      labelStyle: { fill: "var(--ink-2)", fontSize: 12 },
      labelBgStyle: { fill: "var(--paper)" },
    }));
    return { nodes: ns, edges: es, size: placed };
  }, [block, levels, onOpen, full, direction]);

  const wrap = useRef<HTMLDivElement>(null);
  const h = height ?? Math.min(560, Math.max(220, size.height + 40));
  return (
    <div ref={wrap} style={{ height: h }} className="w-full overflow-hidden rounded-card border border-line bg-surface" role="group" aria-label={block.title ?? "Diagram"}>
      <ReactFlow
        style={{ background: "var(--surface)" }}
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        // No fitView: it fits again after onInit and wins, which filled the frame edge to edge (and above 100%). The viewport is set by hand below, with a margin.
        onInit={(rf) => {
          window.setTimeout(() => {
            const w = wrap.current?.clientWidth ?? 800;
            if (size.direction === "TB") {
              // A long path runs down the page: as much of it as fits at a size that can still be read (not below 0.55), the rest panned.
              const zoom = Math.max(0.55, Math.min(1, (w - 48) / Math.max(1, size.width), (h - 32) / Math.max(1, size.height)));
              return void rf.setViewport({ x: (w - size.width * zoom) / 2, y: (h - size.height * zoom > 0 ? (h - size.height * zoom) / 2 : 16), zoom });
            }
            const zoom = Math.min(1, (w - 48) / Math.max(1, size.width), (h - 48) / Math.max(1, size.height));
            void rf.setViewport({ x: (w - size.width * zoom) / 2, y: (h - size.height * zoom) / 2, zoom: Math.max(0.3, zoom) });
          }, 100);
        }}
        minZoom={0.3}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        proOptions={{ hideAttribution: true }}
        onNodeClick={(_, n) => onOpen?.(n.id, block.nodes.find((b) => b.id === n.id)?.link?.unitId)}
      >
      </ReactFlow>
    </div>
  );
}
