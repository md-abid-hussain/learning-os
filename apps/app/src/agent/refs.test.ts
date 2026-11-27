import { describe, expect, it } from "vitest";
import { normalizeMarks, readRefs, RefRegistry } from "./refs";

describe("RefRegistry", () => {
  it("labels passages and pages separately, once each", () => {
    const r = new RefRegistry();
    expect(r.passage({ passageId: "p1", sourceId: "s1", title: "Notes", quote: "q" })).toBe("P1");
    expect(r.web({ url: "https://a.org/x", title: "A" })).toBe("W1");
    expect(r.passage({ passageId: "p2", sourceId: "s1", title: "Notes", quote: "q" })).toBe("P2");
    expect(r.passage({ passageId: "p1", sourceId: "s1", title: "Notes", quote: "q" })).toBe("P1");
    expect(r.web({ url: "https://a.org/x" })).toBe("W1");
    expect(r.size).toBe(3);
  });

  it("refuses an address that is not http(s)", () => {
    const r = new RefRegistry();
    expect(r.web({ url: "javascript:alert(1)" })).toBeNull();
    expect(r.web({ url: "data:text/html,x" })).toBeNull();
  });
});

describe("readRefs", () => {
  const registry = () => {
    const r = new RefRegistry();
    r.passage({ passageId: "p1", sourceId: "s1", title: "Notes", quote: "q" });
    r.web({ url: "https://unrealengine.com/5.8", title: "UE 5.8" });
    return r;
  };

  it("keeps labels a tool returned and drops made-up ones", () => {
    const { text, refs } = readRefs("Lumen is faster [W1]. Osmosis moves water [P1][P9]. Also [W4].", registry());
    expect(text).toBe("Lumen is faster [W1]. Osmosis moves water [P1]. Also.");
    expect(refs.map((r) => r.label)).toEqual(["W1", "P1"]);
    expect(refs[0]).toMatchObject({ url: "https://unrealengine.com/5.8", title: "UE 5.8" });
  });

  it("reads grouped marks", () => {
    expect(normalizeMarks("x [P1, W2] y [P3; 4]")).toBe("x [P1][W2] y [P3][P4]");
    expect(readRefs("Both [P1, W1].", registry()).refs.map((r) => r.label)).toEqual(["P1", "W1"]);
  });

  it("returns no refs and no warning for an uncited general-knowledge answer", () => {
    expect(readRefs("Water boils at 100 °C at sea level.", registry())).toEqual({ text: "Water boils at 100 °C at sea level.", refs: [] });
  });
});
