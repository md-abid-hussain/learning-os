import createDOMPurify from "dompurify";

/**
 * Second layer for diagrams (system design 3.7). The Pack Builder already refuses anything off its allowlist, but a pack
 * can also come from a hand edit, an import or an older build, so the app cleans every SVG again before it reaches the page.
 * The allowlist matches the builder's: drawing elements and plain presentation attributes only. No script, style element,
 * image, foreignObject, animation or event handler, and no reference that leaves the drawing.
 */

/** The Pack Builder's own limits (packages/pack-builder/src/diagrams.ts), applied again at render time. */
const MAX_CHARS = 60_000;
const MAX_ELEMENTS = 800;
/** <use> can be nested to expand exponentially, so a drawing gets only a few. */
const MAX_USE = 20;

const TAGS = [
  "#text",
  "svg", "g", "defs", "title", "desc", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon", "text", "tspan",
  "marker", "linearGradient", "radialGradient", "stop", "use", "symbol", "clipPath",
];

const ATTRIBUTES = [
  "id", "viewBox", "width", "height", "x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry", "d", "points", "transform",
  "fill", "fill-opacity", "fill-rule", "stroke", "stroke-width", "stroke-opacity", "stroke-linecap", "stroke-linejoin",
  "stroke-dasharray", "stroke-dashoffset", "opacity", "font-family", "font-size", "font-weight", "font-style", "text-anchor",
  "dominant-baseline", "letter-spacing", "dx", "dy", "offset", "stop-color", "stop-opacity", "gradientUnits", "gradientTransform",
  "marker-start", "marker-mid", "marker-end", "markerWidth", "markerHeight", "refX", "refY", "orient", "markerUnits", "clip-path",
  "preserveAspectRatio", "xmlns", "href", "xlink:href", "style", "clipPathUnits", "textLength", "lengthAdjust", "vector-effect",
  "pathLength", "visibility", "display", "fx", "fy", "spreadMethod",
];

const STYLE_PROPERTIES = new Set([
  "fill", "stroke", "stroke-width", "stroke-dasharray", "stroke-linecap", "stroke-linejoin", "opacity", "fill-opacity",
  "stroke-opacity", "font-size", "font-family", "font-weight", "font-style", "text-anchor", "dominant-baseline", "letter-spacing",
  "stop-color", "stop-opacity", "display", "visibility",
]);

/** A value that leaves the drawing or runs code. Entities and CSS escapes can hide one, so any is refused. */
function unsafeValue(value: string): boolean {
  if (/[&\\]/.test(value) || value.includes("/*")) return true;
  const v = value.toLowerCase().replace(/\s+/g, "");
  if (/javascript:|vbscript:|data:|expression\(|@import|<|(?:https?:|ftp:|file:)?\/\//.test(v)) return true;
  for (const match of v.matchAll(/url\(([^)]*)\)/g)) {
    if (!match[1]!.replace(/^['"]|['"]$/g, "").startsWith("#")) return true;
  }
  return false;
}

/** Point every url(#shape) at this drawing's own prefixed ids. */
function prefixRefs(value: string): string {
  return value.replace(/url\(\s*['"]?#([^)'"\s]+)['"]?\s*\)/gi, (_m, id: string) => `url(#${prefix}${id})`);
}

type Purifier = ReturnType<typeof createDOMPurify>;
let purifier: Purifier | null = null;
let prefix = "";

function instance(): Purifier {
  if (purifier) return purifier;
  const purify = createDOMPurify(window);
  purify.addHook("afterSanitizeAttributes", (node) => {
    if (!(node instanceof Element)) return;
    for (const attr of [...node.attributes]) {
      const name = attr.name;
      const value = attr.value;
      if (name === "href" || name === "xlink:href") {
        // A link may only point at a shape inside this drawing.
        if (/^#[\w.-]+$/.test(value)) node.setAttribute(name, `#${prefix}${value.slice(1)}`);
        else node.removeAttribute(name);
      } else if (name === "id") {
        node.setAttribute(name, `${prefix}${value}`);
      } else if (name === "style") {
        const kept = value
          .split(";")
          .map((declaration) => declaration.trim())
          .filter((declaration) => {
            const colon = declaration.indexOf(":");
            return colon > 0 && STYLE_PROPERTIES.has(declaration.slice(0, colon).trim().toLowerCase()) && !unsafeValue(declaration.slice(colon + 1));
          });
        if (kept.length > 0) node.setAttribute("style", prefixRefs(kept.join("; ")));
        else node.removeAttribute("style");
      } else if (unsafeValue(value)) {
        node.removeAttribute(name);
      } else if (/url\(/i.test(value)) {
        // url(#shape) points inside the drawing: keep it pointing at this drawing's own ids.
        node.setAttribute(name, prefixRefs(value));
      }
    }
  });
  purifier = purify;
  return purify;
}

/**
 * Clean an SVG string for inline display. Returns an empty string when nothing drawable is left.
 * `idPrefix` is put in front of every id and in front of every reference to one, so two drawings on a page (or a drawing
 * and the page itself) cannot capture each other's ids.
 */
export function sanitizeSvg(svg: string, idPrefix = "dg-"): string {
  if (svg.length > MAX_CHARS) return "";
  const purify = instance();
  prefix = idPrefix;
  const clean = purify.sanitize(svg, {
    ALLOWED_TAGS: TAGS,
    ALLOWED_ATTR: ATTRIBUTES,
    // Whatever the allowlist is told, these never get through.
    FORBID_TAGS: ["script", "style", "image", "foreignObject", "animate", "animateTransform", "animateMotion", "set", "a", "iframe", "object", "embed"],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    KEEP_CONTENT: false,
  });
  if (!/^\s*<svg[\s>]/i.test(clean)) return "";
  // A drawing with more shapes than the builder allows is not one it made: show the description instead.
  if ((clean.match(/<\w/g) ?? []).length > MAX_ELEMENTS || (clean.match(/<use[\s>]/gi) ?? []).length > MAX_USE) return "";
  return clean;
}
