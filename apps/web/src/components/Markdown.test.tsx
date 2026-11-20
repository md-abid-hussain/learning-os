import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Markdown } from "./Markdown";

const html = (text: string, inline = false) => renderToStaticMarkup(<Markdown inline={inline}>{text}</Markdown>);

describe("Markdown", () => {
  it("renders emphasis, lists and tables instead of showing the markers (MD-328)", () => {
    expect(html("This is **bold** and *slanted*.")).toContain("<strong");
    expect(html("This is **bold**")).not.toContain("**");
    expect(html("- one\n- two")).toContain("<li");
    expect(html("| a | b |\n|---|---|\n| 1 | 2 |")).toContain("<table");
  });

  it("writes formulas between single dollar signs as MathML, with no stylesheet needed", () => {
    const out = html("Use $v = u + at$ here.");
    expect(out).toContain("<math");
    expect(out).not.toContain("$v");
    expect(html("$$\nx^2\n$$")).toContain('display="block"');
  });

  it("keeps a formula with markup characters as text, never as HTML", () => {
    const out = html("$\\text{<img src=x onerror=alert(1)>}$");
    expect(out).not.toContain("<img");
    expect(out).toContain("&lt;");
  });

  it("does not turn raw HTML into elements", () => {
    const out = html('Hi <script>alert(1)</script> <img src="http://evil.test/x.png" onerror="alert(1)"> <b onclick="x()">b</b>');
    expect(out).not.toMatch(/<script/i);
    expect(out).not.toMatch(/<img/i);
    expect(out).not.toMatch(/<b[ >]/i);
    expect(out).not.toContain("onclick=\"");
  });

  it("does not load images: the alt text is shown instead", () => {
    const out = html("![A balance scale](https://example.com/balance.png)");
    expect(out).not.toContain("<img");
    expect(out).toContain("A balance scale");
  });

  it("refuses script links and opens real links safely", () => {
    const bad = html("[click](javascript:alert(1))");
    expect(bad).not.toContain("javascript:");
    const good = html("[docs](https://example.com)");
    expect(good).toContain('rel="noopener noreferrer nofollow"');
    expect(good).toContain('target="_blank"');
  });

  it("shows a link whose address was refused as plain text, and keeps page links in the page", () => {
    const bad = html("[click me](javascript:alert(1)) and [data](data:text/html;base64,AAAA)");
    expect(bad).not.toContain("<a");
    expect(bad).toContain("click me");
    const page = html("[top](#top) and [other](/library) and [slash](//evil.test/a) and [irc](irc://x)");
    expect(page).toContain('href="#top"');
    expect(page).not.toContain("target=");
    expect(page).not.toContain('href="//evil.test/a"');
    expect(page).not.toContain("irc:");
    expect(page).toContain("slash");
  });

  it("does not show the parser's message when a formula cannot be read", () => {
    expect(html("$\\frac{1$")).not.toContain("ParseError");
    expect(html("$\\badmacro$")).not.toContain("ParseError");
  });

  it("limits how large a formula can be", () => {
    const out = html("$\\rule{99999em}{99999em}$");
    expect(out).toContain('width="10em"');
    expect(out).not.toContain('width="99999em"');
  });

  it("renders text that is still arriving without throwing", () => {
    const answer = "A **bold** step: $x = \\frac{1}{2}$ and `code` then\n\n```\nfence";
    for (let end = 0; end <= answer.length; end += 1) {
      expect(() => html(answer.slice(0, end))).not.toThrow();
    }
    // An unfinished marker is shown as written until it closes.
    expect(html("an **unfinished")).toContain("**unfinished");
    expect(html("a half $x_{ formula")).toContain("$x_{");
    // A formula KaTeX cannot read is shown, not thrown.
    expect(() => html("$\\frac{1}$ and $\\badmacro$")).not.toThrow();
  });

  it("demotes headings below the page's own h1", () => {
    const out = html("# Title\n\n## Section\n\n#### Detail");
    expect(out).not.toContain("<h1");
    expect(out).not.toContain("<h2");
  });

  it("renders inline text without paragraph wrappers", () => {
    const out = html("**Add** 7", true);
    expect(out).not.toContain("<p");
    expect(out).toContain("<strong");
  });
});
