import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { contrast, dark, light, MARK_INK, textPairs, type TokenSet } from "./tokens";

const css = readFileSync(resolve(process.cwd(), "src/index.css"), "utf8");

function block(selector: RegExp): string {
  const m = selector.exec(css);
  if (!m) throw new Error("block not found");
  const start = css.indexOf("{", m.index);
  return css.slice(start, css.indexOf("\n}", start));
}

const kebab = (k: string) => k.replace(/[A-Z0-9]/g, (c) => `-${c.toLowerCase()}`).replace(/^-/, "");

describe("token contrast (WCAG 2.1 AA, 4.5:1 for text)", () => {
  for (const [name, set] of [["light", light], ["dark", dark]] as const) {
    it(`${name}: every text pair reaches 4.5:1`, () => {
      for (const [fg, bg] of textPairs) {
        const ratio = contrast((set as TokenSet)[fg], (set as TokenSet)[bg]);
        expect(ratio, `${name} ${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
    });
  }
});

describe("the highlighter", () => {
  for (const [name, set] of [["light", light], ["dark", dark]] as const) {
    it(`${name}: fixed dark ink on the mark, and theme ink on the soft mark, reach 4.5:1`, () => {
      expect(contrast(MARK_INK, set.mark)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(set.ink, set.markSoft)).toBeGreaterThanOrEqual(4.5);
    });
  }
});

describe("index.css stays in step with tokens.ts", () => {
  for (const [name, set, re] of [["light", light, /:root\s*\{/], ["dark", dark, /\n\.dark\s*\{/]] as const) {
    it(`${name} variables match`, () => {
      const body = block(re);
      for (const [key, value] of Object.entries(set)) {
        const name = kebab(key);
        const m = new RegExp(`--${name}:\\s*(#[0-9A-Fa-f]{6})`).exec(body);
        expect(m?.[1]?.toUpperCase(), `--${name}`).toBe(value.toUpperCase());
      }
    });
  }
});
