import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { SANDBOX_ATTR, SANDBOX_CSP } from "./runner";

const dir = resolve(process.cwd(), "public/sandbox");
const html = readFileSync(resolve(dir, "frame.html"), "utf8");
const js = readFileSync(resolve(dir, "frame.js"), "utf8");

describe("the code runner frame", () => {
  it("is sandboxed without same-origin, and its page carries the CSP the runner states", () => {
    expect(SANDBOX_ATTR).toBe("allow-scripts");
    expect(html).toContain(`content="${SANDBOX_CSP}"`);
    expect(SANDBOX_CSP).toMatch(/default-src 'none'/);
    expect(SANDBOX_CSP).not.toMatch(/unsafe-inline|unsafe-eval|connect-src|https?:/);
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)/i);
  });
  it("runs code only from its parent, once, and strips network APIs from the worker", () => {
    expect(js).toMatch(/e\.source !== parent/);
    expect(js).toMatch(/started/);
    for (const api of ["fetch", "XMLHttpRequest", "WebSocket", "importScripts", "EventSource"]) expect(js).toContain(`"${api}"`);
  });
});

describe("the hosting header for the frame", () => {
  it("adds sandbox to the same policy for everything under /sandbox", () => {
    const config = JSON.parse(readFileSync(resolve(process.cwd(), "../../firebase.json"), "utf8")) as { hosting: { headers: { source: string; headers: { key: string; value: string }[] }[] } };
    const rule = config.hosting.headers.find((h) => h.source === "/sandbox/**");
    const csp = rule?.headers.find((h) => h.key === "Content-Security-Policy")?.value;
    expect(csp).toBe(`sandbox ${SANDBOX_ATTR}; ${SANDBOX_CSP}`);
  });
});
