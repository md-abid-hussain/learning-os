import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

type Rule = { source: string; headers: { key: string; value: string }[] };
const config = JSON.parse(readFileSync(resolve(process.cwd(), "../../firebase.json"), "utf8")) as { hosting: { ignore: string[]; rewrites: unknown[]; headers: Rule[] } };
const all = new Map(config.hosting.headers.find((r) => r.source === "**")!.headers.map((h) => [h.key, h.value]));
const csp = new Map((all.get("Content-Security-Policy") ?? "").split(";").map((d) => d.trim()).filter(Boolean).map((d) => [d.split(" ")[0]!, d.split(" ").slice(1)]));

describe("hosting headers (firebase.json)", () => {
  it("sends the security headers on every response", () => {
    expect(all.get("X-Content-Type-Options")).toBe("nosniff");
    expect(all.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(all.get("X-Frame-Options")).toBe("SAMEORIGIN");
    expect(all.get("Permissions-Policy")).toMatch(/microphone=\(self\)/);
    expect(all.get("Permissions-Policy")).toMatch(/camera=\(self\)/);
  });

  it("has a Content-Security-Policy with no eval, no inline script, no plugins, and no framing by other sites", () => {
    expect(csp.get("default-src")).toEqual(["'self'"]);
    const scripts = csp.get("script-src")!;
    expect(scripts).not.toContain("'unsafe-inline'");
    expect(scripts).not.toContain("'unsafe-eval'");
    expect(scripts).not.toContain("*");
    expect(scripts).not.toContain("https:");
    expect(csp.get("object-src")).toEqual(["'none'"]);
    expect(csp.get("base-uri")).toEqual(["'self'"]);
    // Own pages only: the code runner is our own static frame, so 'self' (not 'none') is the strictest that works.
    expect(csp.get("frame-ancestors")).toEqual(["'self'"]);
  });

  it("allows only what the app talks to", () => {
    const connect = csp.get("connect-src")!.join(" ");
    for (const host of ["https://*.googleapis.com", "https://*.firebaseapp.com", "https://www.google.com/recaptcha/"]) expect(connect).toContain(host);
    expect(connect).not.toMatch(/(^| )\*( |$)|(^| )https:( |$)/);
    expect(csp.get("worker-src")).toContain("blob:");
    // Nothing unused is allowed: fonts are bundled, and Firestore does not use firebaseio.
    expect(all.get("Content-Security-Policy")).not.toMatch(/fonts\.g|firebaseio/);
  });

  it("caches only the hashed assets for good, and publishes no source maps", () => {
    expect(all.get("Cache-Control")).toBe("no-cache");
    const assets = config.hosting.headers.find((r) => r.source === "/assets/**")!;
    expect(assets.headers).toEqual([{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }]);
    expect(config.hosting.ignore).toContain("**/*.map");
    // Headers and rewrites: assets come after the all-routes rule, so they win (later rules override earlier ones).
    expect(config.hosting.headers.findIndex((r) => r.source === "/assets/**")).toBeGreaterThan(config.hosting.headers.findIndex((r) => r.source === "**"));
  });
});
