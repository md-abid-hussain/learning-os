import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig(({ command }) => {
  if (command === "build" && process.env.NODE_ENV && process.env.NODE_ENV !== "production") {
    throw new Error(`Refusing to build with NODE_ENV=${process.env.NODE_ENV}: it would ship development-only code.`);
  }
  return {
    plugins: [react(), tailwindcss()],
    resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
    build: { target: "esnext", sourcemap: "hidden" },
    // 5180 and up for parallel sessions; 5173/5174 belong to the owner.
    server: { port: 5180, strictPort: false },
    test: { environment: "jsdom", globals: false, setupFiles: ["./src/test-setup.ts"] },
  };
});
