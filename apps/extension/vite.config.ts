import react from "@vitejs/plugin-react";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, loadEnv, type Plugin } from "vite";
import { productionEnvProblems } from "./src/buildChecks";
import { connectableMatches, productionManifestProblems } from "./src/origins";

/** Writes the built manifest with `externally_connectable` set from `VITE_WEB_APP_URL` (see src/origins.ts). */
function manifestOrigins(webAppUrl: string | undefined, production: boolean): Plugin {
  return {
    name: "manifest-origins",
    apply: "build",
    writeBundle(options) {
      const file = resolve(options.dir ?? "dist", "manifest.json");
      const manifest = JSON.parse(readFileSync(file, "utf8")) as { externally_connectable?: { matches: string[] } };
      manifest.externally_connectable = { matches: connectableMatches(webAppUrl, { production }) };
      if (production) {
        const problems = productionManifestProblems(manifest.externally_connectable.matches, webAppUrl);
        if (problems.length) throw new Error(`Refusing to build: ${problems.join("; ")}`);
      }
      writeFileSync(file, `${JSON.stringify(manifest, null, 2)}
`);
    },
  };
}

/**
 * Two entry points and nothing else: the side panel page and the service worker. Manifest V3 pages may not load code from
 * the network, so everything is bundled into the extension. `public/manifest.json` is copied as it is.
 * `pnpm build` is the production build; `pnpm build:dev` (mode development) keeps the App Check debug path for local testing.
 */
export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  if (command === "build" && mode === "production") {
    const problems = productionEnvProblems(env);
    if (problems.length) throw new Error(`Refusing to build the production extension: ${problems.join("; ")}. See apps/extension/README.md.`);
  }
  return {
  plugins: [react(), manifestOrigins(env.VITE_WEB_APP_URL, mode === "production")],
  base: "./",
  build: {
    target: "esnext",
    sourcemap: false,
    rollupOptions: {
      input: { sidepanel: "sidepanel.html", background: "src/background.ts" },
      output: { entryFileNames: "[name].js", chunkFileNames: "assets/[name]-[hash].js", assetFileNames: "assets/[name]-[hash].[ext]" },
    },
  },
  };
});
