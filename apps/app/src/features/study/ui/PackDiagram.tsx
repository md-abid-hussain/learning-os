import { MermaidBlockSchema, type Diagram as DiagramData } from "@learning-os/schema";
import { lazy, Suspense } from "react";
import { Markdown } from "@/components/content/Markdown";
import { Diagram } from "@/components/content/Diagram";
import { ImageFigure } from "./ImageFigure";

const MermaidView = lazy(() => import("@/visuals/blocks/MermaidView"));

/**
 * One visual of a concept (C15): a credited picture, a Mermaid diagram drawn by the same sanitised renderer the tutor's
 * visual blocks use, or an SVG. A Mermaid source the block rules refuse shows its description instead.
 */
export function PackDiagram({ diagram }: { diagram: DiagramData }) {
  if (diagram.format === "image") return <ImageFigure diagram={diagram} />;
  if (diagram.format === "mermaid") {
    const block = MermaidBlockSchema.safeParse({ type: "mermaid", title: diagram.alt.slice(0, 200), source: diagram.content });
    if (block.success) {
      return (
        <figure className="my-4 space-y-2 rounded-card border border-line bg-surface p-4">
          <Suspense fallback={<div className="h-40 animate-pulse rounded-control bg-surface-2" aria-hidden />}>
            <MermaidView block={block.data} />
          </Suspense>
          <figcaption className="text-small text-ink-2">
            <details className="group">
              <summary className="w-fit cursor-pointer rounded-control px-1.5 py-0.5 hover:bg-surface-2">Describe</summary>
              <p className="mt-1">
                <Markdown inline>{diagram.alt}</Markdown>
              </p>
            </details>
          </figcaption>
        </figure>
      );
    }
  }
  return <Diagram diagram={diagram} />;
}
