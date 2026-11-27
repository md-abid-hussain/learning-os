import { parseVisualEnvelope, type ParsedEnvelope, type RejectedBlock, type VisualBlock } from "@learning-os/schema";
import { lazy, Suspense, useMemo } from "react";
import { ShimmerLines } from "@/components/fx";
import { CalloutView, CardsView, MathView, QuizView, StepsView, TableView, TimelineView } from "./blocks/SimpleBlocks";
import type { NodeLevels } from "./blocks/FlowView";
import { describeFlow } from "./describeFlow";

// The heavy renderers are separate chunks: a screen with no diagram or chart pays for neither.
const FlowView = lazy(() => import("./blocks/FlowView"));
const ChartView = lazy(() => import("./blocks/ChartView"));
const PlotView = lazy(() => import("./blocks/PlotView"));
const GeometryView = lazy(() => import("./blocks/GeometryView"));
const CodeView = lazy(() => import("./blocks/CodeView"));
const MermaidView = lazy(() => import("./blocks/MermaidView"));
const SimView = lazy(() => import("./blocks/SimView"));

export interface VisualOptions {
  /** Mastery shading for flow nodes, from the learner model (never from the model's output). */
  levels?: NodeLevels;
  /** A flow node was opened (click or Enter). */
  onOpenNode?: (nodeId: string, unitId?: string) => void;
  /** The learner chose to keep the cards of a `cards` block. */
  onSaveCards?: (cards: Extract<VisualBlock, { type: "cards" }>["cards"]) => void;
}

function Frame({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <figure className="flex flex-col gap-3 rounded-card border border-line bg-surface p-4 sm:p-5">
      {title && <figcaption className="text-small font-medium text-ink-2">{title}</figcaption>}
      {children}
    </figure>
  );
}

function Failure({ type, reason }: { type: string | null; reason?: string }) {
  return (
    <div role="note" className="rounded-card border border-dashed border-line p-4 text-small text-ink-2">
      Could not draw this {type ?? "visual"}. The written answer still stands.
      {reason && <span className="sr-only"> {reason}</span>}
    </div>
  );
}

export function VisualBlockView({ block, options = {} }: { block: VisualBlock; options?: VisualOptions }) {
  switch (block.type) {
    case "flow":
      return (
        <Frame title={block.title}>
          <Suspense fallback={<ShimmerLines lines={4} />}>
            <FlowView block={block} levels={options.levels} onOpen={options.onOpenNode} />
          </Suspense>
          {block.edges.length > 0 && (
            <details className="mt-1 text-small text-ink-2">
              <summary className="w-fit cursor-pointer rounded-control px-1.5 py-0.5 hover:bg-surface-2">Describe</summary>
              <ul className="mt-1 list-disc pl-5">
                {describeFlow(block).map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </details>
          )}
        </Frame>
      );
    case "chart":
      return (
        <Frame title={block.title}>
          <Suspense fallback={<ShimmerLines lines={4} />}>
            <ChartView block={block} />
          </Suspense>
        </Frame>
      );
    case "plot":
      return (
        <Frame title={block.title}>
          <Suspense fallback={<ShimmerLines lines={4} />}>
            <PlotView block={block} />
          </Suspense>
        </Frame>
      );
    case "geometry":
      return (
        <Frame title={block.title}>
          <Suspense fallback={<ShimmerLines lines={4} />}>
            <GeometryView block={block} />
          </Suspense>
        </Frame>
      );
    case "code":
      return (
        <Frame title={block.title}>
          <Suspense fallback={<ShimmerLines lines={4} />}>
            <CodeView block={block} />
          </Suspense>
        </Frame>
      );
    case "mermaid":
      return (
        <Frame title={block.title}>
          <Suspense fallback={<ShimmerLines lines={4} />}>
            <MermaidView block={block} />
          </Suspense>
        </Frame>
      );
    case "sim":
      return (
        <Frame title={block.title}>
          <Suspense fallback={<ShimmerLines lines={4} />}>
            <SimView block={block} />
          </Suspense>
        </Frame>
      );
    case "math":
      return <MathView block={block} />;
    case "table":
      return (
        <Frame title={block.title}>
          <TableView block={block} />
        </Frame>
      );
    case "steps":
      return (
        <Frame title={block.title}>
          <StepsView block={block} />
        </Frame>
      );
    case "cards":
      return (
        <Frame title={block.title}>
          <CardsView block={block} onSave={options.onSaveCards} />
        </Frame>
      );
    case "quiz":
      return (
        <Frame title={block.title}>
          <QuizView block={block} />
        </Frame>
      );
    case "callout":
      return <CalloutView block={block} />;
    case "timeline":
      return (
        <Frame title={block.title}>
          <TimelineView block={block} />
        </Frame>
      );
  }
}

/**
 * Draws a model's visual envelope (or an already-parsed one). Valid blocks are drawn; an invalid one becomes a "could not
 * draw this" card and never blocks the written answer. A bad envelope draws nothing.
 */
export function VisualBlocks({ input, options }: { input: unknown | ParsedEnvelope; options?: VisualOptions }) {
  const parsed = useMemo<ParsedEnvelope>(() => (isParsed(input) ? input : parseVisualEnvelope(input)), [input]);
  if (!parsed.ok && parsed.rejected.length === 0 && parsed.envelope.blocks.length === 0) return null;
  const rejected: readonly RejectedBlock[] = parsed.rejected;
  return (
    <div className="flex flex-col gap-4">
      {parsed.envelope.blocks.map((b, i) => (
        <VisualBlockView key={i} block={b} options={options} />
      ))}
      {rejected.map((r) => (
        <Failure key={`r${r.index}`} type={r.type} reason={r.reason} />
      ))}
    </div>
  );
}

function isParsed(v: unknown): v is ParsedEnvelope {
  return typeof v === "object" && v !== null && "envelope" in v && "rejected" in v && "ok" in v;
}
