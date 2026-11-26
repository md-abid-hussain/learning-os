import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseVisualEnvelope } from "@learning-os/schema";
import { MotionProvider } from "@/lib/motion";
import { angleDeg, boundsOf, pointMap } from "./geometryMath";
import { tokenizeLine } from "./highlight";
import { niceTicks, samplePlot } from "./plotMath";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { RUN_LIMITS, runCode, SANDBOX_ATTR, SANDBOX_CSP, type RunFrame } from "./sandbox/runner";
import { cleanMermaidSvg } from "./blocks/MermaidView";
import { VisualBlocks } from "./VisualBlocks";

/** The renderers are lazy chunks; a full parallel test run can take a few seconds to load them. */
const SLOW = { timeout: 15000 };

const wrap = (input: unknown) =>
  render(
    <MotionProvider initial="off">
      <VisualBlocks input={input} />
    </MotionProvider>,
  );

describe("plot sampling", () => {
  it("breaks the line at a pole instead of drawing a streak", () => {
    const [s] = samplePlot([{ expr: "tan(x)" }], -1.5, 1.5, { min: -5, max: 5 });
    expect(s!.segments.length).toBeGreaterThanOrEqual(1);
    for (const seg of s!.segments) for (const p of seg) expect(Number.isFinite(p.y)).toBe(true);
  });
  it("gives up on an expression the parser rejects without throwing", () => {
    expect(samplePlot([{ expr: "constructor" }], 0, 1)[0]!.segments).toEqual([]);
  });
  it("ticks stay inside the range and increase, for any range (property)", () => {
    fc.assert(
      fc.property(fc.double({ min: -1e4, max: 1e4, noNaN: true }), fc.double({ min: 0.001, max: 1e4, noNaN: true }), (min, span) => {
        const t = niceTicks(min, min + span);
        for (let i = 0; i < t.length; i++) {
          expect(t[i]!).toBeGreaterThanOrEqual(min - span * 1e-6);
          expect(t[i]!).toBeLessThanOrEqual(min + span * (1 + 1e-6));
          if (i) expect(t[i]!).toBeGreaterThan(t[i - 1]!);
        }
        expect(t.length).toBeLessThan(40);
      }),
    );
  });
});

describe("geometry maths", () => {
  const pts = [
    { shape: "point", id: "a", x: 0, y: 0 },
    { shape: "point", id: "b", x: 4, y: 0 },
    { shape: "point", id: "c", x: 0, y: 3 },
  ] as const;
  it("computes the angle from the points", () => {
    const m = pointMap([...pts]);
    expect(angleDeg(m.get("b")!, m.get("a")!, m.get("c")!)).toBeCloseTo(90);
    expect(angleDeg(m.get("a")!, m.get("b")!, m.get("c")!)).toBeCloseTo(36.87, 1);
  });
  it("bounds hold every point and keep the aspect ratio", () => {
    const b = boundsOf([...pts, { shape: "circle", id: "k", center: "a", radius: 5 }], 1.5);
    expect(b.x0).toBeLessThan(-5);
    expect(b.x1).toBeGreaterThan(5);
    expect((b.x1 - b.x0) / (b.y1 - b.y0)).toBeCloseTo(1.5);
  });
});

describe("highlight", () => {
  it("keeps every character, and never makes markup", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 120 }), fc.constantFrom("javascript", "python", "sql"), (line, lang) => {
        expect(tokenizeLine(line, lang).map((t) => t.text).join("")).toBe(line);
      }),
    );
  });
});

describe("sandbox", () => {
  it("is a frame with scripts only, loaded from a static page whose CSP allows no network and no inline script", () => {
    expect(SANDBOX_ATTR).toBe("allow-scripts");
    expect(SANDBOX_ATTR).not.toContain("same-origin");
    const html = readFileSync(resolve(process.cwd(), "public/sandbox/frame.html"), "utf8");
    const js = readFileSync(resolve(process.cwd(), "public/sandbox/frame.js"), "utf8");
    // The page's own policy, and the policy the app documents, say the same: nothing but this frame's own script and blob workers.
    expect(html).toContain("default-src 'none'; script-src 'self'; worker-src blob:");
    expect(SANDBOX_CSP).toContain("default-src 'none'");
    expect(SANDBOX_CSP).not.toMatch(/connect-src|https?:/);
    expect(html.split("<script").length - 1).toBe(1); // no inline script: the only script tag has a src
    expect(html).toContain('<script src="/sandbox/frame.js"></script>');
    // The source is never part of the page; it arrives as a message from the parent only, once.
    expect(js).toContain("e.source !== parent");
    // The worker is stripped of network APIs before the learner's code runs.
    for (const api of ["fetch", "XMLHttpRequest", "WebSocket", "importScripts"]) expect(js).toContain(`"${api}"`);
  });

  const fake = () => {
    let cb: (d: unknown) => void = () => {};
    let destroyed = false;
    const frame: RunFrame = { onMessage: (c) => (cb = c), destroy: () => (destroyed = true) };
    return { frame, say: (d: unknown) => cb(d), destroyed: () => destroyed };
  };

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("stops code that never finishes, at the time limit, and removes the frame", async () => {
    const f = fake();
    const updates: string[] = [];
    const h = runCode("while(true){}", (s) => updates.push(s.status), { createFrame: () => f.frame, timeoutMs: 1000 });
    vi.advanceTimersByTime(999);
    expect(f.destroyed()).toBe(false);
    vi.advanceTimersByTime(2);
    const end = await h.done;
    expect(end.status).toBe("timeout");
    expect(f.destroyed()).toBe(true);
    expect(end.lines.at(-1)!.text).toMatch(/Stopped after 1 second/);
  });

  it("collects output, ends on done, and ignores messages after the end", async () => {
    const f = fake();
    const h = runCode("console.log(1)", () => {}, { createFrame: () => f.frame });
    f.say({ k: "log", t: "1" });
    f.say({ k: "done" });
    f.say({ k: "log", t: "late" });
    const end = await h.done;
    expect(end.status).toBe("done");
    expect(end.lines.map((l) => l.text)).toEqual(["1"]);
  });

  it("marks a run with an error line as error, and ignores malformed messages", async () => {
    const f = fake();
    const h = runCode("x", () => {}, { createFrame: () => f.frame });
    f.say(null);
    f.say("log");
    f.say({ k: "err", t: "ReferenceError: x is not defined" });
    f.say({ k: "done" });
    expect((await h.done).status).toBe("error");
  });

  it("stops an output flood at the line limit", async () => {
    const f = fake();
    const h = runCode("for(;;)console.log(1)", () => {}, { createFrame: () => f.frame });
    for (let i = 0; i < RUN_LIMITS.maxLines + 20; i++) f.say({ k: "log", t: "x" });
    const end = await h.done;
    expect(end.status).toBe("limit");
    expect(end.lines.length).toBeLessThanOrEqual(RUN_LIMITS.maxLines + 1);
    expect(f.destroyed()).toBe(true);
  });

  it("refuses source over the size limit without creating a frame", async () => {
    const create = vi.fn();
    const h = runCode("a".repeat(RUN_LIMITS.maxSourceBytes + 1), () => {}, { createFrame: create });
    expect((await h.done).status).toBe("error");
    expect(create).not.toHaveBeenCalled();
  });

  it("Stop ends a running run", async () => {
    const f = fake();
    const h = runCode("1", () => {}, { createFrame: () => f.frame });
    h.stop();
    expect((await h.done).status).toBe("done");
    expect(f.destroyed()).toBe(true);
  });
});

describe("advanced blocks render", { timeout: 30000 }, () => {
  it("draws a plot with its legend, a figure, and rejects an unsafe expression into the could-not-draw card", async () => {
    wrap({ v: 1, blocks: [{ type: "plot", x: { min: -3, max: 3 }, functions: [{ expr: "x^2" }] }, { type: "plot", x: { min: 0, max: 1 }, functions: [{ expr: "constructor" }] }] });
    expect(await screen.findByRole("img", { name: /Plot of x\^2/ }, SLOW)).toBeTruthy();
    expect(screen.getAllByText(/Could not draw this plot/).length).toBe(1);
  });

  it("draws geometry with computed lengths", async () => {
    wrap({
      v: 1,
      blocks: [
        {
          type: "geometry",
          objects: [
            { shape: "point", id: "a", x: 0, y: 0 },
            { shape: "point", id: "b", x: 3, y: 0 },
            { shape: "point", id: "c", x: 0, y: 4 },
            { shape: "segment", id: "s", from: "b", to: "c", label: "hyp" },
            { shape: "angle", id: "an", a: "b", vertex: "a", b: "c" },
          ],
        },
      ],
    });
    expect(await screen.findByText("hyp: length 5", {}, SLOW)).toBeTruthy();
    expect(screen.getByText(/angle bac: 90 degrees/)).toBeTruthy();
  });

  it("shows code as text with a Run button only for runnable JavaScript, and never runs on its own", async () => {
    wrap({ v: 1, blocks: [{ type: "code", language: "javascript", source: "console.log('<b>hi</b>')", runnable: true }, { type: "code", language: "python", source: "print(1)", runnable: true }] });
    expect(await screen.findAllByRole("button", { name: "Run" }, SLOW)).toHaveLength(1);
    expect(screen.getByText(/Running python is not available/)).toBeTruthy();
    expect(document.querySelector("iframe")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Run" }));
    const frame = document.querySelector("iframe")!;
    expect(frame.getAttribute("sandbox")).toBe("allow-scripts");
    expect(document.body.innerHTML).not.toContain("<b>hi</b>");
  });
});

describe("validation guards for the advanced blocks", () => {
  it("rejects over-cap and unsafe input before anything is drawn", () => {
    const r = parseVisualEnvelope({
      v: 1,
      blocks: [
        { type: "plot", x: { min: 0, max: 1 }, functions: [{ expr: "x" }], extra: 1 },
        { type: "geometry", objects: [{ shape: "segment", id: "s", from: "a", to: "b" }] },
        { type: "code", language: "javascript", source: "x", runnable: true, highlight: [9] },
        { type: "mermaid", source: "flowchart TD\nA-->B\nclick A href \"x\"" },
        { type: "sim", sim: "projectile", params: { speed: 1e9 } },
      ],
    });
    expect(r.envelope.blocks).toHaveLength(0);
    expect(r.rejected).toHaveLength(5);
  });
});

describe("mermaid output cleaning", () => {
  it("drops scripts and event handlers, and refuses CSS that loads a resource", () => {
    const ok = cleanMermaidSvg('<svg xmlns="http://www.w3.org/2000/svg"><style>.a{fill:#fff}</style><script>alert(1)</script><g onclick="x()"><rect class="a" width="5" height="5"/></g></svg>')!;
    expect(ok).toContain("<rect");
    expect(ok).not.toMatch(/script|onclick/);
    expect(cleanMermaidSvg('<svg xmlns="http://www.w3.org/2000/svg"><style>@import url(https://evil.test/x.css);</style><rect/></svg>')).toBeNull();
    expect(cleanMermaidSvg('<svg xmlns="http://www.w3.org/2000/svg"><style>.a{background:url(https://evil.test/p.png)}</style><rect/></svg>')).toBeNull();
  });
  const SVG = (inner: string) => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">${inner}</svg>`;
  it("renders malicious diagram fixtures inert", () => {
    const attacks = [
      SVG('<a href="javascript:alert(1)"><text>x</text></a>'),
      SVG('<foreignObject><iframe src="https://evil.test"></iframe><img src=x onerror=alert(1)></foreignObject>'),
      SVG('<rect width="5" height="5"><animate attributeName="href" values="javascript:alert(1)"/></rect>'),
      SVG('<rect width="5" height="5"><animateTransform attributeName="transform" onbegin="alert(1)"/></rect>'),
      SVG('<image href="https://evil.test/p.png"/>'),
      SVG('<use href="https://evil.test/x.svg#a"/><use xlink:href="data:image/svg+xml,<svg/>"/>'),
      SVG('<rect onload="alert(1)" onmouseover="alert(1)" width="5" height="5"/>'),
      SVG('<svg onload="alert(1)"></svg>'),
      SVG('<set attributeName="onclick" to="alert(1)"/>'),
    ];
    for (const a of attacks) {
      const out = cleanMermaidSvg(a);
      expect(out ?? "").not.toMatch(/javascript:|onerror|onload|onbegin|onmouseover|onclick|evil\.test|<iframe|<foreignObject|<image|<animate|<set|data:/i);
    }
    expect(cleanMermaidSvg(SVG('<g><rect width="1" height="1"/><text>ok</text></g>'))).toContain("<text>ok</text>");
  });
  it("keeps Mermaid's own child-selector CSS", () => {
    const out = cleanMermaidSvg(SVG("<style>.labelText > tspan{fill:#000}</style><g><rect width=\"1\" height=\"1\"/></g>"));
    expect(out).toContain("<rect");
  });
  it("refuses CSS that hides a loader behind an escape or an entity", () => {
    for (const css of ["@import url(//evil.test/x.css)", ".a{background:u\\72l(https://evil.test/p.png)}", ".a{background:image-set('https://evil.test/p.png' 1x)}", "@font-face{font-family:x;src:url(https://evil.test/f.woff)}", ".a{fill:&#117;rl(https://evil.test)}", ".a{behavior:url(x.htc)}"])
      expect(cleanMermaidSvg(SVG(`<style>${css}</style><rect/>`)), css).toBeNull();
  });
  it("draws a simulation from validated data with its controls", async () => {
    wrap({ v: 1, blocks: [{ type: "sim", sim: "projectile", params: { speed: 30, angle: 45 } }] });
    expect(await screen.findByRole("img", { name: /Projectile launched/ }, SLOW)).toBeTruthy();
    expect(screen.getAllByRole("slider").length).toBe(3);
  }, 30000);
});
