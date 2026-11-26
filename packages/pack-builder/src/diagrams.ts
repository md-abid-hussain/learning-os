/**
 * Diagram validators (ADR-006, system design 3.7). The model writes SVG or Mermaid as text; nothing is
 * accepted unless it passes a strict allowlist. A diagram that fails is rejected, never repaired by hand.
 * The app also sanitises at render time (DOMPurify), so this is one of two layers, not the only one.
 */

export type DiagramCheck = { ok: true; content: string } | { ok: false; reason: string };

export const MAX_SVG_CHARS = 60_000;
export const MAX_MERMAID_CHARS = 8_000;

const SVG_ELEMENTS = new Set([
  "svg", "g", "defs", "title", "desc", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon",
  "text", "tspan", "marker", "linearGradient", "radialGradient", "stop", "use", "symbol", "clipPath",
]);

const SVG_ATTRIBUTES = new Set([
  "id", "viewBox", "width", "height", "x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry",
  "d", "points", "transform", "fill", "fill-opacity", "fill-rule", "stroke", "stroke-width", "stroke-opacity",
  "stroke-linecap", "stroke-linejoin", "stroke-dasharray", "stroke-dashoffset", "opacity", "font-family",
  "font-size", "font-weight", "font-style", "text-anchor", "dominant-baseline", "letter-spacing", "dx", "dy",
  "offset", "stop-color", "stop-opacity", "gradientUnits", "gradientTransform", "marker-start", "marker-mid",
  "marker-end", "markerWidth", "markerHeight", "refX", "refY", "orient", "markerUnits", "clip-path",
  "preserveAspectRatio", "role", "aria-label", "aria-labelledby", "aria-describedby", "aria-hidden",
  "xmlns", "xmlns:xlink", "href", "xlink:href", "style", "version", "clipPathUnits", "textLength",
  "lengthAdjust", "vector-effect", "pathLength", "xml:space", "visibility", "display", "fx", "fy",
  "spreadMethod", "patternUnits",
]);

const STYLE_PROPERTIES = new Set([
  "fill", "stroke", "stroke-width", "stroke-dasharray", "stroke-linecap", "stroke-linejoin", "opacity",
  "fill-opacity", "stroke-opacity", "font-size", "font-family", "font-weight", "font-style", "text-anchor",
  "dominant-baseline", "letter-spacing", "stop-color", "stop-opacity", "display", "visibility",
]);

const XMLNS_VALUES: Record<string, string> = {
  xmlns: "http://www.w3.org/2000/svg",
  "xmlns:xlink": "http://www.w3.org/1999/xlink",
};

const MAX_ELEMENTS = 800;
/** <use> can be nested to expand exponentially, so a drawing gets only a few. */
const MAX_USE = 20;
const MAX_DEPTH = 24;

const fail = (reason: string): DiagramCheck => ({ ok: false, reason });

/** A value that points anywhere outside the document, or runs code, is refused whatever the attribute. */
function dangerousValue(value: string): string | undefined {
  const v = value.toLowerCase().replace(/\s+/g, "");
  if (v.includes("javascript:") || v.includes("vbscript:")) return "a script URL";
  if (v.includes("data:")) return "a data URL";
  if (v.includes("<") || v.includes("expression(")) return "markup or an expression inside a value";
  if (/(?:https?:|ftp:|file:)?\/\//.test(v)) return "an external reference";
  for (const match of v.matchAll(/url\(([^)]*)\)/g)) {
    const target = match[1]!.replace(/^['"]|['"]$/g, "");
    if (!target.startsWith("#")) return "a url() that is not a local #id";
  }
  if (v.includes("@import")) return "an @import";
  return undefined;
}

function checkStyle(style: string): string | undefined {
  for (const declaration of style.split(";")) {
    if (!declaration.trim()) continue;
    const colon = declaration.indexOf(":");
    if (colon < 0) return "a malformed style attribute";
    const property = declaration.slice(0, colon).trim().toLowerCase();
    if (!STYLE_PROPERTIES.has(property)) return `the style property "${property}"`;
  }
  return undefined;
}

const ATTRIBUTE = /\s+([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/y;
const ENTITY = /&(?!(?:amp|lt|gt|quot|apos|#\d{1,6}|#x[0-9a-fA-F]{1,5});)/;

/** Check an SVG string. Rejects scripts, event handlers, external references, and anything off the allowlist. */
export function validateSvg(input: string): DiagramCheck {
  const svg = input.trim();
  if (svg.length === 0) return fail("The SVG is empty.");
  if (svg.length > MAX_SVG_CHARS) return fail(`The SVG is longer than ${MAX_SVG_CHARS} characters.`);
  if (!/^<svg[\s>]/.test(svg)) return fail("The SVG must start with an <svg> element (no XML declaration or doctype).");
  if (svg.includes("<!") || svg.includes("<?")) return fail("The SVG contains a comment, doctype, CDATA section or processing instruction.");

  const stack: string[] = [];
  let pos = 0;
  let elements = 0;
  let uses = 0;
  let closedRoot = false;

  while (pos < svg.length) {
    const lt = svg.indexOf("<", pos);
    const textEnd = lt < 0 ? svg.length : lt;
    const text = svg.slice(pos, textEnd);
    if (ENTITY.test(text)) return fail("The SVG uses an entity that is not one of the five standard ones.");
    if (closedRoot && text.trim()) return fail("Text after the closing </svg>.");
    if (lt < 0) break;

    const gt = svg.indexOf(">", lt);
    if (gt < 0) return fail("A tag is not closed.");
    const raw = svg.slice(lt + 1, gt);

    if (raw.startsWith("/")) {
      const name = raw.slice(1).trim();
      if (stack.pop() !== name) return fail(`The closing tag </${name}> does not match an open element.`);
      if (stack.length === 0) closedRoot = true;
      pos = gt + 1;
      continue;
    }
    if (closedRoot) return fail("More than one root element.");

    const selfClosing = raw.endsWith("/");
    const body = selfClosing ? raw.slice(0, -1) : raw;
    const nameMatch = /^([A-Za-z][\w:.-]*)/.exec(body);
    if (!nameMatch) return fail("A tag has no valid name.");
    const name = nameMatch[1]!;
    if (!SVG_ELEMENTS.has(name)) return fail(`The element <${name}> is not allowed.`);
    elements += 1;
    if (name === "use" && (uses += 1) > MAX_USE) return fail(`The SVG has more than ${MAX_USE} <use> elements.`);
    if (elements > MAX_ELEMENTS) return fail(`The SVG has more than ${MAX_ELEMENTS} elements.`);

    let rest = body.slice(name.length);
    ATTRIBUTE.lastIndex = 0;
    const seen = new Set<string>();
    let consumed = 0;
    for (;;) {
      ATTRIBUTE.lastIndex = consumed;
      const match = ATTRIBUTE.exec(rest);
      if (!match) break;
      consumed = ATTRIBUTE.lastIndex;
      const attr = match[1]!;
      const value = match[2] ?? match[3] ?? "";
      if (/^on/i.test(attr)) return fail(`The event handler attribute "${attr}" is not allowed.`);
      if (!SVG_ATTRIBUTES.has(attr)) return fail(`The attribute "${attr}" is not allowed.`);
      if (seen.has(attr)) return fail(`The attribute "${attr}" appears twice on <${name}>.`);
      seen.add(attr);
      if (attr in XMLNS_VALUES) {
        if (value !== XMLNS_VALUES[attr]) return fail(`${attr} must be ${XMLNS_VALUES[attr]}.`);
      } else if (attr === "href" || attr === "xlink:href") {
        if (!/^#[\w.-]+$/.test(value)) return fail("Links must point to an id in the same SVG (#id).");
      } else {
        // Entities are decoded by the browser after our checks, so "u&#114l(" would hide a url(. A drawing has no
        // reason to put one in an attribute value, so any "&" there is refused.
        // The same goes for CSS escapes ("=rl(" is "url("), which browsers decode inside style and paint attributes.
        if (/[&\\]/.test(value) || value.includes("/*")) return fail(`The attribute "${attr}" contains an entity, escape or comment, which is not allowed in attribute values.`);
        const bad = dangerousValue(value);
        if (bad) return fail(`The attribute "${attr}" contains ${bad}.`);
        if (attr === "style") {
          const styleProblem = checkStyle(value);
          if (styleProblem) return fail(`The style attribute has ${styleProblem}.`);
        }
      }
    }
    rest = rest.slice(consumed);
    if (rest.trim()) return fail(`The tag <${name}> has attributes that are not quoted or not well formed.`);
    if (stack.length === 0 && name !== "svg") return fail("The root element must be <svg>.");

    if (!selfClosing) {
      stack.push(name);
      if (stack.length > MAX_DEPTH) return fail(`The SVG is nested deeper than ${MAX_DEPTH} levels.`);
    } else if (stack.length === 0) {
      closedRoot = true;
    }
    pos = gt + 1;
  }
  if (stack.length > 0) return fail(`The element <${stack[stack.length - 1]}> is never closed.`);
  if (!closedRoot) return fail("The SVG is not complete.");
  if (!/\sviewBox\s*=/.test(svg.slice(0, svg.indexOf(">") + 1))) return fail("The root <svg> needs a viewBox so it can scale.");
  return { ok: true, content: svg };
}

const MERMAID_HEADERS =
  /^(?:(?:flowchart|graph)\s+(?:TB|TD|BT|RL|LR)\b|sequenceDiagram\b|classDiagram(?:-v2)?\b|stateDiagram(?:-v2)?\b|erDiagram\b|mindmap\b|timeline\b|pie\b|journey\b)/;

/** Check a Mermaid diagram. A code fence around it is removed. Rejects directives, click handlers, links and HTML. */
export function validateMermaid(input: string): DiagramCheck {
  let text = input.trim();
  const fenced = /^```(?:mermaid)?\s*\n([\s\S]*?)\n?```$/i.exec(text);
  if (fenced) text = fenced[1]!.trim();
  if (text.length === 0) return fail("The diagram is empty.");
  if (text.length > MAX_MERMAID_CHARS) return fail(`The diagram is longer than ${MAX_MERMAID_CHARS} characters.`);
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) return fail("The diagram contains control characters.");
  const lines = text.split(/\r?\n/);
  const first = lines.find((l) => l.trim() && !l.trim().startsWith("%%"))?.trim() ?? "";
  if (!MERMAID_HEADERS.test(first)) return fail("The diagram must start with a supported type such as flowchart TD, sequenceDiagram or mindmap.");
  const lower = text.toLowerCase();
  if (text.includes("%%{")) return fail("Mermaid directives (%%{ ... }) are not allowed.");
  // Statements can follow a ";" on the same line, so they are matched there too. Only statements count: the words "click" or "link" inside a label are fine.
  if (/(?:^|[;\t])\s*(?:click|callback|links?)\b/im.test(text)) return fail("click handlers, callbacks and links are not allowed.");
  // `@{ ... }` is shape metadata that can carry URLs and icons; url() in classDef or style loads a resource.
  if (text.includes("@{")) return fail("Shape metadata (@{ ... }) is not allowed.");
  if (/url\s*\(/.test(lower)) return fail("url() is not allowed.");
  if (/\/\/|javascript:|data:|vbscript:/.test(lower)) return fail("Links and URLs are not allowed.");
  if (/\bhref\b|<script|securitylevel/.test(lower)) return fail("The diagram contains a link, script or security setting.");
  if (/<(?!br\s*\/?>)[a-zA-Z/!]/.test(text)) return fail("HTML tags are not allowed (only <br>).");
  return { ok: true, content: text };
}

export type DiagramFormat = "svg" | "mermaid";

export function validateDiagram(format: DiagramFormat, content: string): DiagramCheck {
  return format === "svg" ? validateSvg(content) : validateMermaid(content);
}
