import type { VitePWAOptions } from "vite-plugin-pwa";

/**
 * Service worker and manifest (system design 3.3: "App shell and assets: Service worker (Workbox precache)").
 *
 * - The worker precaches only the built shell: HTML, JS, CSS, icons and the Latin font files. Nothing else is cached at
 *   run time, so Google and Firebase endpoints (sign-in, Firestore, App Check, model calls) always go to the network, and the
 *   on-device model stays with Chrome. There is deliberately no `runtimeCaching`.
 * - `registerType: "prompt"`: a new worker waits until the person chooses "Reload" (src/pwa/UpdatePrompt.tsx). No auto-reload.
 * - Registration is manual and happens only in a production build (src/pwa/register.ts); the dev worker is off.
 */
export const pwaOptions: Partial<VitePWAOptions> = {
  registerType: "prompt",
  injectRegister: false,
  devOptions: { enabled: false },
  manifest: {
    name: "Learning OS",
    short_name: "Learning OS",
    description: "Paste your syllabus, get a course. The tutor answers on your device when it can, and in the cloud when it can't.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#F6F6F7",
    theme_color: "#F6F6F7",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/favicon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
    ],
  },
  workbox: {
    // No sw.js.map either.
    sourcemap: false,
    // Latin and Latin-extended fonts only: the other subsets are large and load on demand by unicode-range.
    globPatterns: ["**/*.{js,css,html,svg,png,webmanifest}", "**/*-latin-*.woff2"],
    // Client-side routes open from the cached shell. `/__/` is Firebase Hosting's reserved path (the sign-in handler): never ours.
    navigateFallback: "/index.html",
    navigateFallbackDenylist: [/^\/__\//],
    cleanupOutdatedCaches: true,
    // Take over only on "Reload" (the page posts SKIP_WAITING); never mid-session.
    skipWaiting: false,
    clientsClaim: false,
  },
};
