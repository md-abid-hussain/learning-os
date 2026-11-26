import { describe, expect, it } from "vitest";
import { MAX_MERMAID_CHARS, MAX_SVG_CHARS, validateDiagram, validateMermaid, validateSvg } from "./diagrams";
import { GOOD_SVG } from "./test-utils";

const svg = (inner: string, attrs = 'viewBox="0 0 10 10"') => `<svg ${attrs}>${inner}</svg>`;

describe("validateSvg", () => {
  it("refuses @{ metadata and url() but allows the words click and link in labels", () => {
    expect(validateMermaid("flowchart TD\n  A@{ icon: 'x' } --> B").ok).toBe(false);
    expect(validateMermaid("flowchart TD\n  classDef c fill:#fff,background:url(https://x.test/a.png)\n  A:::c --> B").ok).toBe(false);
    expect(validateMermaid("flowchart TD\n  A --> B; click A call f()").ok).toBe(false);
    expect(validateMermaid("flowchart TD\n  A[Click the link] --> B[Link layer]").ok).toBe(true);
  });
  it("accepts a plain diagram and returns it unchanged", () => {
    expect(validateSvg(GOOD_SVG)).toEqual({ ok: true, content: GOOD_SVG });
  });

  it("accepts the usual drawing elements, gradients, markers and local references", () => {
    const ok = svg(
      '<defs><linearGradient id="g"><stop offset="0" stop-color="red"/></linearGradient><marker id="m" markerWidth="4" markerHeight="4" refX="2" refY="2" orient="auto"><path d="M0 0L4 2L0 4z"/></marker></defs>' +
        '<g transform="translate(1 1)"><path d="M0 0 L5 5" stroke="url(#g)" marker-end="url(#m)" style="stroke-width: 2; fill: none"/><use href="#m"/></g><text x="1" y="2">a &amp; b</text>',
    );
    expect(validateSvg(ok).ok).toBe(true);
  });

  const rejected: [string, string][] = [
    ["a script element", svg("<script>alert(1)</script>")],
    ["an event handler", svg('<rect onclick="x()" width="1" height="1"/>')],
    ["an onload handler on the root", '<svg viewBox="0 0 1 1" onload="x()"></svg>'],
    ["an uppercase event handler", svg('<rect ONCLICK="x()"/>')],
    ["a foreignObject", svg("<foreignObject><div>hi</div></foreignObject>")],
    ["an image element", svg('<image href="#a"/>')],
    ["a style element", svg("<style>rect{fill:red}</style>")],
    ["an animation that can set a link", svg('<a href="x"><set attributeName="href" to="javascript:x"/></a>')],
    ["an external href", svg('<use href="https://evil.example/x.svg#a"/>')],
    ["an xlink external href", svg('<use xlink:href="//evil.example/a"/>')],
    ["a javascript: href", svg('<use href="javascript:alert(1)"/>')],
    ["a data URL in a value", svg('<rect fill="data:text/html,x"/>')],
    ["an external url() paint", svg('<rect fill="url(https://evil.example/p)"/>')],
    ["an external url() in a style", svg('<rect style="fill: url(http://evil.example/p)"/>')],
    ["an @import in a style", svg('<rect style="fill: red; @import url(x)"/>')],
    ["a url( hidden by a numeric character reference in a style", svg('<rect style="fill:u&#114l(&#47&#47evil.example/a.svg#x)"/>')],
    ["a url( hidden by entities in clip-path", svg('<g clip-path="u&#114l(http&#58;&#47&#47evil.example/x.svg#c)"/>')],
    ["a url( hidden by a CSS escape in a paint attribute", svg(String.raw`<rect fill="\75rl(ext.svg#a)"/>`)],
    ["a url( hidden by a CSS escape in a style", svg(String.raw`<rect style="fill:\75rl(ext.svg#a)"/>`)],
    ["slashes hidden by CSS escapes", svg(String.raw`<rect fill="url(\2f\2fevil.example/x#a)"/>`)],
    ["a CSS comment in a value", svg('<rect fill="u/**/rl(x)"/>')],
    ["a class attribute", svg('<rect class="fixed inset-0 z-50"/>')],
    ["too many use elements", svg('<defs><g id="a"><rect/></g></defs>' + '<use href="#a"/>'.repeat(21))],
    ["a disallowed style property", svg('<rect style="behavior: url(x.htc)"/>')],
    ["a doctype", '<!DOCTYPE svg><svg viewBox="0 0 1 1"></svg>'],
    ["an entity declaration", '<!DOCTYPE svg [<!ENTITY x "y">]><svg viewBox="0 0 1 1">&x;</svg>'],
    ["an undefined entity", svg("<text>&nbsp;</text>")],
    ["a CDATA section", svg("<text><![CDATA[x]]></text>")],
    ["a comment", svg("<!-- hi --><rect/>")],
    ["an XML declaration", '<?xml version="1.0"?><svg viewBox="0 0 1 1"></svg>'],
    ["an unquoted attribute", svg("<rect width=1/>")],
    ["an unknown attribute", svg('<rect data-x="1"/>')],
    ["a repeated attribute", svg('<rect width="1" width="2"/>')],
    ["a bad xmlns", '<svg xmlns="http://evil.example/ns" viewBox="0 0 1 1"></svg>'],
    ["a link that is not a local id", svg('<use href="other.svg#a"/>')],
    ["markup inside a value", svg('<rect fill="<b>"/>')],
    ["text before the root", 'hello <svg viewBox="0 0 1 1"></svg>'],
    ["something after the root", `${svg("")}<svg viewBox="0 0 1 1"></svg>`],
    ["a different root", '<g viewBox="0 0 1 1"></g>'],
    ["an unclosed element", '<svg viewBox="0 0 1 1"><g></svg>'],
    ["a mismatched closing tag", '<svg viewBox="0 0 1 1"><g></rect></svg>'],
    ["a tag that is never closed", '<svg viewBox="0 0 1 1"'],
    ["a missing viewBox", "<svg><rect/></svg>"],
    ["an empty string", "   "],
    ["text that is not SVG", "just words"],
  ];
  it.each(rejected)("rejects %s", (_name, input) => {
    const result = validateSvg(input);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason.length).toBeGreaterThan(5);
  });

  it("rejects an SVG over the size limit, too many elements, and very deep nesting", () => {
    expect(validateSvg(svg(`<!--${"x".repeat(MAX_SVG_CHARS)}-->`)).ok).toBe(false);
    expect(validateSvg(svg("<rect/>".repeat(900))).ok).toBe(false);
    expect(validateSvg(svg("<g>".repeat(30) + "</g>".repeat(30))).ok).toBe(false);
  });

  it("accepts a self-closing root with a viewBox", () => {
    expect(validateSvg('<svg viewBox="0 0 1 1"/>').ok).toBe(true);
  });
});

describe("validateMermaid", () => {
  it.each([
    "flowchart TD\n  A[Start] --> B{Choice}\n  B -->|yes| C[Done]",
    "graph LR\n  a --> b",
    "sequenceDiagram\n  A->>B: hello",
    "classDiagram\n  class Animal",
    "stateDiagram-v2\n  [*] --> Still",
    "erDiagram\n  CUSTOMER ||--o{ ORDER : places",
    "mindmap\n  root((Heart))",
    "timeline\n  title History",
    "pie title Pets\n  \"Dogs\" : 3",
    "%% a comment first\nflowchart TD\n  A --> B",
    "flowchart TD\n  A[Line one<br/>line two] --> B",
  ])("accepts %j", (input) => {
    expect(validateMermaid(input).ok).toBe(true);
  });

  it("removes a code fence around the diagram", () => {
    expect(validateMermaid("```mermaid\nflowchart TD\n  A --> B\n```")).toEqual({ ok: true, content: "flowchart TD\n  A --> B" });
  });

  it.each([
    ["a directive", '%%{init: {"securityLevel": "loose"}}%%\nflowchart TD\n  A --> B'],
    ["a click handler", 'flowchart TD\n  A --> B\n  click A callback "tip"'],
    ["a link", "flowchart TD\n  A[<a href='x'>x</a>] --> B"],
    ["an external URL", "flowchart TD\n  A[see https://evil.example] --> B"],
    ["a javascript URL", "flowchart TD\n  A[javascript:alert(1)] --> B"],
    ["a click after a semicolon", "flowchart TD\nA-->B; click A call alert(1)"],
    ["a click after a tab", "flowchart TD\nA-->B\tclick A callback"],
    ["a link statement", 'sequenceDiagram\n  A->>B: hi\n  links A: {"x": "y"}'],
    ["a protocol-relative URL", "flowchart TD\n  A[see //evil.example/x] --> B"],
    ["a script tag", "flowchart TD\n  A[<script>x</script>] --> B"],
    ["an image tag", "flowchart TD\n  A[<img src=x onerror=y>] --> B"],
    ["an unsupported diagram type", "gitGraph\n  commit"],
    ["no diagram type", "A --> B"],
    ["an empty diagram", "   "],
    ["a control character", "flowchart TD\n  A --> B\u0007"],
  ])("rejects %s", (_name, input) => {
    expect(validateMermaid(input).ok).toBe(false);
  });

  it("rejects a diagram over the size limit", () => {
    expect(validateMermaid(`flowchart TD\n${"  A --> B\n".repeat(MAX_MERMAID_CHARS)}`).ok).toBe(false);
  });
});

describe("validateDiagram", () => {
  it("picks the validator by format", () => {
    expect(validateDiagram("svg", GOOD_SVG).ok).toBe(true);
    expect(validateDiagram("mermaid", GOOD_SVG).ok).toBe(false);
    expect(validateDiagram("svg", "flowchart TD\n A --> B").ok).toBe(false);
  });
});
