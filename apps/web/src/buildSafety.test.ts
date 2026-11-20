import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith(".test.ts") ? [path] : [];
  });
}

describe("production bundle safety", () => {
  // `const env = import.meta.env` makes Vite inline the whole env object (debug token included) and keeps run-time-only
  // guards alive. Build-time values must be read as `import.meta.env.NAME` so Vite can replace them and drop dead branches.
  it("never aliases or spreads import.meta.env", () => {
    for (const file of sources(join(import.meta.dirname))) {
      const text = readFileSync(file, "utf8");
      expect(text, file).not.toMatch(/=\s*import\.meta\.env\s*[;,\n]/);
      expect(text, file).not.toMatch(/\.\.\.\s*import\.meta\.env/);
      expect(text, file).not.toMatch(/import\.meta\.env\s*\)/);
    }
  });

  // The credits project (paid models) is a development convenience with a secret debug token. Its variables may be read in one
  // place, and only behind `import.meta.env.DEV`, so a production build removes them and what they hold.
  it("reads the credits project's variables only in firebase.ts and only behind import.meta.env.DEV", () => {
    for (const file of sources(join(import.meta.dirname))) {
      const text = readFileSync(file, "utf8");
      if (file.endsWith("firebase.ts") || file.endsWith("vite-env.d.ts")) continue;
      expect(text, file).not.toContain("VITE_QUOTA_");
    }
    const firebase = readFileSync(join(import.meta.dirname, "firebase.ts"), "utf8");
    const reads = firebase.split("\n").filter((line) => line.includes("import.meta.env.VITE_QUOTA_"));
    expect(reads.length).toBeGreaterThan(0);
    // Each read sits inside a block or expression that starts with the DEV guard.
    expect(firebase).toMatch(/const creditsConfig = import\.meta\.env\.DEV\s*\?\s*\{/);
    expect(firebase).toMatch(/const creditsDebugToken = import\.meta\.env\.DEV \? import\.meta\.env\.VITE_QUOTA_APPCHECK_DEBUG_TOKEN/);
    expect(firebase).toMatch(/creditsProjectId: string \| undefined = import\.meta\.env\.DEV \? import\.meta\.env\.VITE_QUOTA_FIREBASE_PROJECT_ID/);
    const outsideGuards = reads.filter((line) => !/VITE_QUOTA_(FIREBASE_(API_KEY|AUTH_DOMAIN|PROJECT_ID|APP_ID|MESSAGING_SENDER_ID)|APPCHECK_DEBUG_TOKEN)/.test(line));
    expect(outsideGuards).toEqual([]);
  });
});
