import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig, loadEnv } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { pwaOptions } from "./pwa.config";

export default defineConfig(({ command, mode }) => {
  // A production build must never point at local emulators. Fail the build loudly instead of shipping a broken deploy.
  if (command === "build") {
    const env = loadEnv(mode, process.cwd(), "VITE_");
    // `vite build` normally sets NODE_ENV=production. If something sets it otherwise, import.meta.env.DEV becomes true and
    // the dev-only branches (App Check debug token, emulators, dev hooks) would be kept in the bundle.
    if (process.env.NODE_ENV && process.env.NODE_ENV !== "production") {
      throw new Error(`Refusing to build with NODE_ENV=${process.env.NODE_ENV}: it would ship development-only code. Unset it and rebuild.`);
    }
    if (env.VITE_USE_EMULATORS === "true" || mode === "emulators") {
      throw new Error("Emulator mode is for development only. Unset VITE_USE_EMULATORS (and do not build with --mode emulators).");
    }
  }
  return {
    plugins: [react(), tailwindcss(), VitePWA(pwaOptions)],
    resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
    // Hidden: maps are generated for debugging but not referenced from the bundle, so hosting does not serve them by link.
    build: { target: "esnext", sourcemap: "hidden" },
    server: { port: 5173 },
  };
});
