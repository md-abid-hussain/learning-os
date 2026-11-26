import { useId, useMemo } from "react";
import type { Diagram as DiagramData } from "@learning-os/schema";
import { sanitizeSvg } from "./sanitizeSvg";
import { Markdown } from "./Markdown";

/**
 * A pack diagram with its description. An SVG is cleaned again here before it is placed in the page, and the figure is
 * named by the diagram's alt text for a screen reader. Mermaid and image diagrams are not drawn yet: the learner gets
 * the description, which every diagram has.
 */
export function Diagram({ diagram }: { diagram: DiagramData }) {
  const prefix = `dg-${useId().replace(/\W/g, "")}-`;
  const svg = useMemo(() => (diagram.format === "svg" ? sanitizeSvg(diagram.content, prefix) : ""), [diagram, prefix]);

  return (
    <figure className="my-4 space-y-2 rounded-card border border-line bg-surface p-4">
      {svg ? (
        <div
          role="img"
          aria-label={diagram.alt}
          // Cleaned by sanitizeSvg above: allowlisted drawing elements only.
          dangerouslySetInnerHTML={{ __html: svg }}
          className="mx-auto max-w-[480px] overflow-hidden text-ink [&>svg]:h-auto [&>svg]:w-full"
        />
      ) : null}
      {svg ? (
        // The drawing already carries this text for a screen reader; sighted readers open it when they want it.
        <figcaption className="text-small text-ink-2">
          <details className="group">
            <summary className="w-fit cursor-pointer rounded-control px-1.5 py-0.5 hover:bg-surface-2">Describe</summary>
            <p className="mt-1">
              <Markdown inline>{diagram.alt}</Markdown>
            </p>
          </details>
        </figcaption>
      ) : (
        <figcaption className="text-small text-ink-2">
          <Markdown inline>{diagram.alt}</Markdown>
        </figcaption>
      )}
    </figure>
  );
}
