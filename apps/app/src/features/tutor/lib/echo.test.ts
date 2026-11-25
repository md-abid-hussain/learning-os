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

import { isBadReply } from "./echo";
describe("an unusable reply from an overflowed model", () => {
  const context = "Subtracting the same amount from both sides keeps the equation balanced so the variable can be isolated.";
  it("catches empty, scrap, echo and off-topic text", () => {
    expect(isBadReply("", q, context)).toBe(true);
    expect(isBadReply(".", q, context)).toBe(true);
    expect(isBadReply(q, q, context)).toBe(true);
    expect(isBadReply("The quarterly marketing budget exceeded projections across several regional divisions last autumn.", q, context)).toBe(true);
  });
  it("keeps a real answer, a short one, and one from general knowledge", () => {
    expect(isBadReply("Because it keeps the equation balanced [P1].", q, context)).toBe(false);
    expect(isBadReply("To keep it equal.", q, context)).toBe(false);
    for (const short of ["No.", "x = 5", "42", "Yes [P1]"]) expect(isBadReply(short, "Is x = 5?", context)).toBe(false);
    expect(isBadReply("Doing the same thing to both sides never changes the solution, which is why subtracting from both sides is allowed.", q, "")).toBe(false);
  });
});
