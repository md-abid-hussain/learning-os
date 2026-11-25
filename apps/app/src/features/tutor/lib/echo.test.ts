import { describe, expect, it } from "vitest";
import { isEcho } from "./echo";

const q = "Why do we subtract from both sides?";
describe("an echoed question is not an answer", () => {
  it("catches the question sent back as it was, loosely, or with a citation", () => {
    expect(isEcho(q, q)).toBe(true);
    expect(isEcho("why do we subtract from both sides", q)).toBe(true);
    expect(isEcho("Why do we subtract from both sides? [P1]", q)).toBe(true);
    expect(isEcho("  ", q)).toBe(true);
    expect(isEcho("", q)).toBe(true);
  });
  it("lets a real answer through, even one that repeats the question's words", () => {
    expect(isEcho("We subtract the same amount from both sides to keep the equation balanced, so x stays alone.", q)).toBe(false);
    expect(isEcho("Subtracting from both sides keeps the equation balanced.", q)).toBe(false);
    expect(isEcho("Because it keeps it equal.", q)).toBe(false);
  });
});
