import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { connectableMatches } from "./origins";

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
