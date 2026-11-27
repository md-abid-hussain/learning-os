import { describe, expect, it } from "vitest";
import { clampCrop } from "./image";

describe("clampCrop", () => {
  it("keeps a box inside the photo, whichever way it was dragged", () => {
    expect(clampCrop({ x: 0.5, y: 0.5, w: -0.3, h: -0.2 })).toEqual({ x: 0.2, y: 0.3, w: 0.3, h: 0.2 });
    const edge = clampCrop({ x: 0.8, y: 0.9, w: 0.5, h: 0.5 })!;
    expect(edge.x + edge.w).toBeCloseTo(1);
    expect(edge.y + edge.h).toBeCloseTo(1);
  });
  it("treats a click (a tiny box) as no crop", () => {
    expect(clampCrop({ x: 0.5, y: 0.5, w: 0.01, h: 0.3 })).toBeNull();
  });
});
