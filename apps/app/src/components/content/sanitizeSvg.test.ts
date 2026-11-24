// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { sanitizeSvg } from "./sanitizeSvg";

const wrap = (inner: string, attrs = "") => `<svg viewBox="0 0 10 10" ${attrs}>${inner}</svg>`;

describe("sanitizeSvg", () => {
  it("keeps an ordinary drawing", () => {
    const out = sanitizeSvg(wrap('<rect x="1" y="1" width="4" height="4" fill="#bfdbfe" stroke="currentColor"/><text x="2" y="3" fill="currentColor">x</text>'));
    expect(out).toContain("<rect");
    expect(out).toContain('fill="#bfdbfe"');
    expect(out).toContain("<text");
  });

  it("removes scripts, event handlers, foreignObject and animation", () => {
    const out = sanitizeSvg(
      wrap(
        '<script>alert(1)</script><rect width="1" height="1" onclick="alert(1)" onload="x()"/><foreignObject><div>hi</div></foreignObject><animate attributeName="x" to="9"/><set attributeName="x" to="1"/><style>rect{fill:red}</style>',
      ),
    );
    expect(out).not.toMatch(/script|onclick|onload|foreignObject|<animate|<set|<style|alert/i);
    expect(out).toContain("<rect");
  });

  it("removes images, links and anything that points outside the drawing", () => {
    const out = sanitizeSvg(
      wrap(
        '<image href="https://evil.test/x.png"/><a href="https://evil.test"><rect width="1" height="1"/></a><use href="https://evil.test/a.svg#b"/><rect width="1" height="1" fill="url(https://evil.test/x)"/><rect width="1" height="1" fill="url(data:image/svg+xml;base64,AAAA)"/><rect width="1" height="1" stroke="javascript:alert(1)"/>',
      ),
    );
    expect(out).not.toMatch(/evil\.test|<image|<a[ >]|javascript|data:/i);
  });

  it("refuses a hidden url() written with an entity or a CSS escape", () => {
    expect(sanitizeSvg(wrap('<rect width="1" height="1" fill="u&#114l(https://evil.test/x)"/>'))).not.toContain("evil.test");
    expect(sanitizeSvg(wrap('<rect width="1" height="1" style="fill:\\75rl(https://evil.test/x)"/>'))).not.toContain("evil.test");
  });

  it("keeps only safe style properties", () => {
    const out = sanitizeSvg(wrap('<rect width="1" height="1" style="fill: red; position: fixed; background: url(https://evil.test/x)"/>'));
    expect(out).toContain("fill: red");
    expect(out).not.toMatch(/position|background|evil\.test/);
  });

  it("gives every id a prefix and points references at the prefixed ids", () => {
    const out = sanitizeSvg(
      wrap('<defs><linearGradient id="g"><stop offset="0" stop-color="red"/></linearGradient><marker id="m"/></defs><rect width="1" height="1" fill="url(#g)" marker-end="url(#m)"/><use href="#g"/>'),
      "p1-",
    );
    expect(out).toContain('id="p1-g"');
    expect(out).toContain("url(#p1-g)");
    expect(out).toContain("url(#p1-m)");
    expect(out).toContain('href="#p1-g"');
  });

  it("returns nothing when no drawing is left or the input is not an svg", () => {
    expect(sanitizeSvg("<div>not a drawing</div>")).toBe("");
    expect(sanitizeSvg("")).toBe("");
    expect(sanitizeSvg("<script>alert(1)</script>")).toBe("");
  });

  it("keeps the words in labels and the title, and drops text that sits inside forbidden elements", () => {
    const out = sanitizeSvg(wrap('<title>A balance</title><desc>Two pans</desc><text x="1" y="2">x + 3 <tspan>= 7</tspan></text><script>steal()</script><style>rect{fill:red}</style>'));
    expect(out).toContain("<title>A balance</title>");
    expect(out).toContain("<desc>Two pans</desc>");
    expect(out).toMatch(/<text[^>]*>x \+ 3 <tspan>= 7<\/tspan><\/text>/);
    expect(out).not.toMatch(/steal|rect\{fill/);
  });

  it("points a url(#id) inside a style attribute at the prefixed id too", () => {
    const out = sanitizeSvg(wrap('<defs><linearGradient id="g"/></defs><rect width="1" height="1" style="fill:url(#g)"/>'), "p2-");
    expect(out).toMatch(/style="fill:\s*url\(#p2-g\)"/);
  });

  it("refuses a drawing larger than the Pack Builder would make", () => {
    expect(sanitizeSvg(wrap("<g></g>".repeat(900)))).toBe("");
    expect(sanitizeSvg(wrap('<symbol id="s"/>' + '<use href="#s"/>'.repeat(21)))).toBe("");
    expect(sanitizeSvg(wrap('<text>' + "a".repeat(70_000) + "</text>"))).toBe("");
    expect(sanitizeSvg(wrap('<symbol id="s"/>' + '<use href="#s"/>'.repeat(20)))).toContain("<use");
  });
});
