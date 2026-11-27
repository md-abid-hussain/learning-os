import { describe, expect, it } from "vitest";
import { cleanMermaidSvg, MERMAID_CONFIG } from "./MermaidView";

/** A word from each source that must still be readable in the cleaned drawing. */
const LABELS: Record<string, string> = { flowchart: "Start", sequenceDiagram: "hello", classDiagram: "Animal", stateDiagram: "Idle", erDiagram: "CUSTOMER" };

// jsdom has no layout, so Mermaid needs a measuring stub to draw at all.
const proto = SVGElement.prototype as unknown as Record<string, unknown>;
proto.getBBox ??= () => ({ x: 0, y: 0, width: 80, height: 20 });
proto.getComputedTextLength ??= () => 40;

const SOURCES: Record<string, string> = {
  flowchart: "flowchart TD\n  A[Start] --> B{Check}\n  B -->|yes| C[Done]\n  classDef k fill:#fff,stroke:#333\n  class A k",
  sequenceDiagram: "sequenceDiagram\n  participant A\n  participant B\n  A->>B: hello\n  Note over A,B: a note\n  loop every day\n    B-->>A: reply\n  end",
  classDiagram: "classDiagram\n  class Animal {\n    +name\n    +eat()\n  }\n  Animal <|-- Dog",
  stateDiagram: "stateDiagram-v2\n  [*] --> Idle\n  Idle --> Busy: work\n  Busy --> [*]",
  erDiagram: "erDiagram\n  CUSTOMER ||--o{ ORDER : places",
};

describe("real Mermaid output goes through the cleaner", () => {
  for (const [type, source] of Object.entries(SOURCES)) {
    it(`${type}: kept, and nothing that loads or runs survives`, async () => {
      const { default: mermaid } = await import("mermaid");
      mermaid.initialize(MERMAID_CONFIG);
      const { svg } = await mermaid.render(`t${type}`, source);
      const out = cleanMermaidSvg(svg);
      expect(out, "Mermaid's own output must not be refused").not.toBeNull();
      expect(out).toMatch(/^<svg/);
      // Labels must survive: Mermaid 12 puts them in <foreignObject> (which is removed) unless htmlLabels is off at the top level.
      expect(out).toMatch(/<text|<tspan/);
      expect(out).toContain(LABELS[type]!);
      expect(out).not.toMatch(/<script|<foreignObject|\son\w+=|javascript:|https?:\/\/(?!www\.w3\.org)/i);
    }, 30000);
  }
});
