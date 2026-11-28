import createDOMPurify from "dompurify";
import { useEffect, useId, useState } from "react";
import { ShimmerLines } from "@/components/fx";
import type { MermaidB } from "./types";
import { wrappingWidthFor } from "../labels";

/**
 * Mermaid source from the schema (diagram types whitelisted, no click or init directives). Mermaid runs with
 * `securityLevel: "strict"` and plain SVG labels; its SVG is then cleaned again, and refused if its CSS can load anything.
 */
export function cleanMermaidSvg(svg: string): string | null {
  const purify = createDOMPurify(window);
  // Links may only point at a shape inside the drawing; anything else is dropped.
  purify.addHook("afterSanitizeAttributes", (node) => {
    if (!(node instanceof Element)) return;
    for (const name of ["href", "xlink:href"]) {
      const v = node.getAttribute(name);
      if (v !== null && !/^#[\w.-]+$/.test(v)) node.removeAttribute(name);
    }
  });
  let out: string;
  try {
    out = purify.sanitize(svg, {
      USE_PROFILES: { svg: true, svgFilters: false },
      ADD_TAGS: ["style"],
      FORBID_TAGS: ["script", "foreignObject", "iframe", "image", "a", "animate", "animateTransform", "animateMotion", "set", "mpath", "feImage", "object", "embed", "link", "meta", "base"],
      ALLOW_DATA_ATTR: false,
    });
  } finally {
    purify.removeAllHooks();
  }
  if (!out) return null;
  const css = [...out.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join("\n");
  // CSS escapes and entities can spell url( or @import without writing it, so any is refused along with the loaders themselves.
  // DOMPurify writes ">" in a stylesheet as &gt; (Mermaid uses child selectors), so those three are read back first.
  const plainCss = css.replace(/&(?:gt|lt|amp|quot);/g, " ");
  if (/\\|&/.test(plainCss)) return null;
  if (/@import|@font-face|image-set\(|src\s*\(|cross-fade\(|-webkit-image-set|url\(\s*['"]?(?!#)|expression\(|behavior\s*:|-moz-binding|javascript:|<script/i.test(css + out.replace(/<style[\s\S]*?<\/style>/gi, ""))) return null;
  return out;
}

export const MERMAID_CONFIG = {
  startOnLoad: false,
  securityLevel: "strict" as const,
  theme: "base" as const,
  // Mermaid 12 reads the top-level setting; with only the flowchart one, labels stay in <foreignObject>, which the cleaner removes (empty boxes).
  htmlLabels: false,
  flowchart: { htmlLabels: false },
  themeVariables: { fontFamily: "Geist Variable, system-ui, sans-serif", primaryColor: "#E4E6FB", primaryBorderColor: "#4338CA", primaryTextColor: "#0E1116", lineColor: "#4B5463" },
};

/** The config for one diagram: labels wrap at spaces within a width that fits the longest word, so no word is split (MD-512). */
export function mermaidConfigFor(source: string) {
  const width = wrappingWidthFor(source);
  return { ...MERMAID_CONFIG, flowchart: { ...MERMAID_CONFIG.flowchart, wrappingWidth: width }, mindmap: { maxNodeWidth: width } };
}

export default function MermaidView({ block }: { block: MermaidB }) {
  const id = "mm" + useId().replace(/\W/g, "");
  const [svg, setSvg] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    setSvg(null);
    setFailed(false);
    (async () => {
      try {
        const { default: mermaid } = await import("mermaid");
        mermaid.initialize(mermaidConfigFor(block.source));
        const { svg: raw } = await mermaid.render(id, block.source);
        const clean = cleanMermaidSvg(raw);
        if (live) clean ? setSvg(clean) : setFailed(true);
      } catch {
        if (live) setFailed(true);
      }
    })();
    return () => {
      live = false;
    };
  }, [block.source, id]);

  if (failed)
    return (
      <div className="flex flex-col gap-2">
        <p className="text-small text-ink-2">This diagram could not be drawn. Its source:</p>
        <pre className="overflow-x-auto rounded-lg border border-line bg-surface-2/60 p-3 font-mono text-mono">{block.source}</pre>
      </div>
    );
  if (!svg) return <ShimmerLines lines={4} />;
  // Cleaned by cleanMermaidSvg above.
  return <div role="img" aria-label={block.title ?? "Diagram"} className="overflow-x-auto [&>svg]:mx-auto [&>svg]:h-auto [&>svg]:max-w-full" dangerouslySetInnerHTML={{ __html: svg }} />;
}
