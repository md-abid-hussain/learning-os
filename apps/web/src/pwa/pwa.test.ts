import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { pwaOptions } from "../../pwa.config";

const root = join(import.meta.dirname, "..", "..", "..", "..");

describe("service worker configuration", () => {
  const workbox = pwaOptions.workbox ?? {};

  // Google and Firebase calls (sign-in, Firestore, App Check, model calls) must always reach the network. The worker only
  // precaches build output, so any run-time caching rule would be a way for those responses to land in a cache.
  it("has no run-time caching rules", () => {
    expect(workbox.runtimeCaching ?? []).toEqual([]);
    expect(JSON.stringify(workbox)).not.toMatch(/googleapis|firebase|gstatic/i);
  });

  it("waits for the person to choose Reload", () => {
    expect(pwaOptions.registerType).toBe("prompt");
    expect(workbox.skipWaiting).toBe(false);
    expect(workbox.clientsClaim).toBe(false);
  });

  it("opens client-side routes from the shell but leaves Firebase's reserved /__/ paths alone", () => {
    expect(workbox.navigateFallback).toBe("/index.html");
    const denied = workbox.navigateFallbackDenylist ?? [];
    expect(denied.some((re) => re.test("/__/auth/handler"))).toBe(true);
    expect(denied.some((re) => re.test("/w/abc/today"))).toBe(false);
  });

  it("declares installable icons including a maskable one", () => {
    const icons = pwaOptions.manifest ? pwaOptions.manifest.icons ?? [] : [];
    expect(icons.some((i) => i.sizes === "192x192" && i.purpose === "any")).toBe(true);
    expect(icons.some((i) => i.sizes === "512x512" && i.purpose === "any")).toBe(true);
    expect(icons.some((i) => i.sizes === "512x512" && i.purpose === "maskable")).toBe(true);
  });

  // `vite dev` and `vite --mode emulators` are not production builds, so import.meta.env.PROD is false there.
  it("registers only in a production build and the dev worker is off", () => {
    expect(pwaOptions.devOptions?.enabled).toBe(false);
    const register = readFileSync(join(import.meta.dirname, "register.ts"), "utf8");
    expect(register).toMatch(/if \(!import\.meta\.env\.PROD/);
  });
});

describe("firebase.json hosting", () => {
  const hosting = JSON.parse(readFileSync(join(root, "firebase.json"), "utf8")).hosting;

  it("rewrites every route to index.html", () => {
    expect(hosting.rewrites).toContainEqual({ source: "**", destination: "/index.html" });
  });

  it("never lets the browser cache the shell, the service worker or the manifest between deploys", () => {
    const rule = hosting.headers.find((h: { source: string }) => h.source.includes("sw.js"));
    expect(rule.source).toMatch(/index\.html/);
    expect(rule.source).toMatch(/manifest\.webmanifest/);
    expect(rule.headers).toContainEqual({ key: "Cache-Control", value: "no-cache" });
  });
});
