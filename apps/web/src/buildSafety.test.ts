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
});
