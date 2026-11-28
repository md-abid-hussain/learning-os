import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TEST_SITE_MATCHES, connectableMatches, isAllowedSender, productionManifestProblems } from "./origins";

const manifest = JSON.parse(readFileSync(new URL("../public/manifest.json", import.meta.url), "utf8")) as { key: string; externally_connectable: { matches: string[] } };

describe("connectableMatches", () => {
  it("matches the manifest's checked-in list by default", () => {
    expect(connectableMatches()).toEqual(manifest.externally_connectable.matches);
  });
  it("adds the origin of a custom app address, once", () => {
    expect(connectableMatches("https://app.example.org/some/path?x=1")).toEqual([...connectableMatches(), "https://app.example.org/*"]);
    expect(connectableMatches("https://learning-os-ai.web.app/capture")).toEqual(connectableMatches());
  });
  it("ignores anything that is not a plain http(s) address", () => {
    for (const bad of ["", "not a url", "javascript:alert(1)", "chrome-extension://abc", "https://user:pw@evil.example"]) expect(connectableMatches(bad)).toEqual(connectableMatches());
  });
});

describe("the extension id the app addresses", () => {
  it("is the id the pinned manifest key gives (so the app's default EXTENSION_ID reaches it)", () => {
    const hex = createHash("sha256").update(Buffer.from(manifest.key, "base64")).digest("hex").slice(0, 32);
    const id = [...hex].map((c) => String.fromCharCode("a".charCodeAt(0) + parseInt(c, 16))).join("");
    const bridge = readFileSync(new URL("../../app/src/features/capture/lib/bridge.ts", import.meta.url), "utf8");
    expect(bridge).toContain(`|| "${id}"`);
  });
});

describe("production matches", () => {
  it("leave out localhost unless the app address is local", () => {
    expect(connectableMatches(undefined, { production: true })).toEqual(["https://learning-os-ai.web.app/*", "https://learning-os-ai.firebaseapp.com/*", ...TEST_SITE_MATCHES]);
    expect(connectableMatches("http://localhost:5173", { production: true })).toContain("http://localhost/*");
  });
});

describe("the test site", () => {
  it("is in the production list whatever the app address is, both its web.app and firebaseapp.com origins", () => {
    for (const url of [undefined, "https://learning-os-ai.web.app", "https://fb-ailogic26vrt-3333.web.app"]) {
      const matches = connectableMatches(url, { production: true });
      expect(matches).toEqual(expect.arrayContaining(["https://learning-os-ai.web.app/*", "https://fb-ailogic26vrt-3333.web.app/*", "https://fb-ailogic26vrt-3333.firebaseapp.com/*"]));
      expect(new Set(matches).size).toBe(matches.length);
      expect(productionManifestProblems(matches, url)).toEqual([]);
    }
  });
  it("lets the test site's pages in, and nothing that only looks like it", () => {
    const matches = connectableMatches(undefined, { production: true });
    for (const origin of ["https://fb-ailogic26vrt-3333.web.app", "https://fb-ailogic26vrt-3333.firebaseapp.com"]) expect(isAllowedSender({ origin }, matches)).toBe(true);
    for (const origin of ["http://fb-ailogic26vrt-3333.web.app", "https://fb-ailogic26vrt-3333.web.app.evil.example", "https://evil-fb-ailogic26vrt-3333.web.app"]) expect(isAllowedSender({ origin }, matches)).toBe(false);
  });
});

describe("isAllowedSender", () => {
  const matches = connectableMatches();
  it("accepts the listed origins, and localhost on any port", () => {
    for (const origin of ["https://learning-os-ai.web.app", "https://learning-os-ai.firebaseapp.com", "http://localhost:5173", "http://localhost"]) expect(isAllowedSender({ origin }, matches)).toBe(true);
    expect(isAllowedSender({ url: "https://learning-os-ai.web.app/capture?x=1" }, matches)).toBe(true);
  });
  it("refuses everything else", () => {
    const bad = [undefined, {}, { origin: "null" }, { origin: "https://evil.example" }, { origin: "https://learning-os-ai.web.app.evil.example" }, { origin: "http://learning-os-ai.web.app" }, { origin: "https://localhost" }, { origin: "http://localhost.evil.example" }, { origin: "http://127.0.0.1:5173" }, { origin: "chrome-extension://abcdefghijklmnop" }, { url: "file:///C:/x.html" }];
    for (const sender of bad) expect(isAllowedSender(sender, matches)).toBe(false);
  });
  it("refuses a local page when the production list has no localhost", () => {
    expect(isAllowedSender({ origin: "http://localhost:5173" }, connectableMatches(undefined, { production: true }))).toBe(false);
  });
});

describe("productionManifestProblems", () => {
  it("is empty for the production list", () => {
    expect(productionManifestProblems(connectableMatches(undefined, { production: true }))).toEqual([]);
    expect(productionManifestProblems(connectableMatches("https://app.example.org/x", { production: true }), "https://app.example.org/x")).toEqual([]);
  });
  it("names a local match, or one that is not https, in a production build", () => {
    expect(productionManifestProblems(connectableMatches())).toHaveLength(1);
    expect(productionManifestProblems(["http://example.org/*"])).toHaveLength(1);
    expect(productionManifestProblems(["https://*/*"])).toHaveLength(1);
    expect(productionManifestProblems(connectableMatches(), "http://localhost:5173")).toEqual([]);
  });
});
