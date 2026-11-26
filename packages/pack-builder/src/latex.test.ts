import { describe, expect, it } from "vitest";
import { wrapBareLatex } from "./latex";

describe("LaTeX the device wrote without dollar signs", () => {
  it("wraps a whole formula, keeping \\text{...} with its spaces", () => {
    expect(wrapBareLatex("MAP = DBP + \\frac{1}{3} \\times \\text{Pulse Pressure}")).toBe("$MAP = DBP + \\frac{1}{3} \\times \\text{Pulse Pressure}$");
  });
  it("keeps a closing full stop or comma outside the formula", () => {
    expect(wrapBareLatex("MAP = DBP + \\frac{1}{3} PP.")).toBe("$MAP = DBP + \\frac{1}{3} PP$.");
  });
  it("wraps only the formula inside a sentence", () => {
    expect(wrapBareLatex("The power is P = V \\times I when both are known.")).toBe("The power is $P = V \\times I$ when both are known.");
  });
  it("leaves text with dollar signs, text with no commands, and plain words alone", () => {
    for (const same of ["Power is $P = V I$.", "Ohm's law relates V and I.", "x = 5", ""]) expect(wrapBareLatex(same)).toBe(same);
  });
});
