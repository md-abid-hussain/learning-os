import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/**
 * Two entry points and nothing else: the side panel page and the service worker. Manifest V3 pages may not load code from
 * the network, so everything is bundled into the extension. `public/manifest.json` is copied as it is.
 * `pnpm build` is the production build; `pnpm build:dev` (mode development) keeps the App Check debug path for local testing.
 */
export default defineConfig({
  plugins: [react()],
  base: "./",
  build: {
    target: "esnext",
    sourcemap: false,
    rollupOptions: {
      input: { sidepanel: "sidepanel.html", background: "src/background.ts" },
      output: { entryFileNames: "[name].js", chunkFileNames: "assets/[name]-[hash].js", assetFileNames: "assets/[name]-[hash].[ext]" },
    },
  },
});
