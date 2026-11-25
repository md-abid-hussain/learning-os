import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { VitePWA } from "vite-plugin-pwa";
import { pwaOptions } from "./pwa.config";

export default defineConfig(({ command }) => {
  if (command === "build" && process.env.NODE_ENV && process.env.NODE_ENV !== "production") {
    throw new Error(`Refusing to build with NODE_ENV=${process.env.NODE_ENV}: it would ship development-only code.`);
  }
  return {
    plugins: [react(), tailwindcss(), VitePWA(pwaOptions)],
    resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
    // No source maps in a build unless asked for (SOURCEMAP=1, for debugging a build locally): hosting ignores *.map as well, but a map that was never made cannot be published by mistake.
    build: {
      target: "esnext",
      sourcemap: process.env.SOURCEMAP ? "hidden" : false,
      rollupOptions: {
        output: {
          // Zod and its configuration (src/zodConfig.ts) share one chunk, so the configuration runs the moment Zod loads: before any
          // module that builds a schema when it loads. (Run from `main.tsx` alone it comes too late: the chunks main imports run first.)
          manualChunks: (id) => (/node_modules[\/]zod[\/]/.test(id) || /src[\/]zodConfig\.ts$/.test(id) ? "zod" : undefined),
        },
      },
    },
    // 5180 and up for parallel sessions; 5173/5174 belong to the owner.
    server: { port: 5180, strictPort: false },
    test: { environment: "jsdom", globals: false, setupFiles: ["./src/test-setup.ts"] },
  };
});
