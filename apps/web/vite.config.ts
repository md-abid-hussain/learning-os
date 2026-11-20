import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ command, mode }) => {
  // A production build must never point at local emulators. Fail the build loudly instead of shipping a broken deploy.
  if (command === "build") {
    const env = loadEnv(mode, process.cwd(), "VITE_");
    if (env.VITE_USE_EMULATORS === "true" || mode === "emulators") {
      throw new Error("Emulator mode is for development only. Unset VITE_USE_EMULATORS (and do not build with --mode emulators).");
    }
  }
  return {
    plugins: [react(), tailwindcss()],
    resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
    build: { target: "esnext", sourcemap: true },
    server: { port: 5173 },
  };
});
