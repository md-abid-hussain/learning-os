import { PackSchema, type Question } from "@learning-os/schema";
import { describe, expect, it } from "vitest";
import sample from "./fixtures/sample-math-8.json";
import { chooseHint, leaksAnswer, numbersIn } from "./hintLeak";

const pack = PackSchema.parse(sample);
const q = (id: string): Question => pack.questions.find((x) => x.id === id)!;

describe("numbersIn", () => {
  it("finds numbers that stand alone, not parts of terms or words", () => {
    expect(numbersIn("Subtract 5 from both sides, then divide by 3")).toEqual([5, 3]);
    expect(numbersIn("You have $3x = 15$ now")).toEqual([15]);
    expect(numbersIn("x2 and 5x and step3")).toEqual([]);
    expect(numbersIn("It is 16/2 or -4 or 2.5")).toEqual([8, -4, 2.5]);
  });
});

describe("leaksAnswer: numbers with units and LaTeX fractions", () => {
  const numeric = (answer: string) => ({ type: "numeric" as const, answer, options: undefined });
  it("catches a hint that gives a compound-unit key away (the key could not be read before)", () => {
    expect(leaksAnswer("So M at the cut is 24 kN·m.", numeric("24 kN·m"))).toBe(true);
    expect(leaksAnswer("Multiply 8 kN by the 3 m arm.", numeric("24 kN·m"))).toBe(false);
  });
  it("catches the number glued to a unit, or written as a LaTeX fraction", () => {
    expect(leaksAnswer("It comes to 8km", numeric("8"))).toBe(true);
    expect(leaksAnswer("That's 12.5m", numeric("12.5 m"))).toBe(true);
    expect(leaksAnswer("so x=8m", numeric("8"))).toBe(true);
    expect(leaksAnswer("$x = \\frac{16}{2}$", numeric("8"))).toBe(true);
    expect(leaksAnswer("$x=\\frac{1}{2}$", numeric("0.5"))).toBe(true);
    expect(leaksAnswer("$x=\\frac{1}{2}$", numeric("1/2"))).toBe(true);
    expect(leaksAnswer("about $\\dfrac{2}{3}$", numeric("2/3"))).toBe(true);
  });
  it("still allows terms and words that merely contain digits and letters", () => {
    expect(leaksAnswer("Divide the 8x term by 4, then use the 3m side", numeric("8"))).toBe(false);
    expect(leaksAnswer("Look at step2 and the $\\frac{3}{4}$ part", numeric("8"))).toBe(false);
  });
});

describe("leaksAnswer: numeric", () => {
  const taxi = q("q-word-taxi"); // answer 8
  it("refuses a hint that states the answer in any form", () => {
    for (const hint of ["The answer is 8.", "So k = 8 km", "That gives $x = 8$", "It works out to 16/2", "8", "Eight-ish: 8.0"]) {
      expect(leaksAnswer(hint, taxi), hint).toBe(true);
    }
  });
  it("allows a hint that only points at the method", () => {
    for (const hint of ["Subtract the fixed fee from 126 first.", "Divide what is left by the price per kilometre.", "Check the 12 rupees per km."]) {
      expect(leaksAnswer(hint, taxi), hint).toBe(false);
    }
  });
  it("does not mistake 8 inside a longer number or a term", () => {
    expect(leaksAnswer("Try 18 or 80 or 8x", taxi)).toBe(false);
  });
  it("catches a negative answer and a fractional one", () => {
    expect(leaksAnswer("So it is -3", { type: "numeric", answer: "-3", options: undefined })).toBe(true);
    expect(leaksAnswer("So it is −3", { type: "numeric", answer: "-3", options: undefined })).toBe(true);
    expect(leaksAnswer("So it is 0.5", { type: "numeric", answer: "1/2", options: undefined })).toBe(true);
  });
});

describe("leaksAnswer: multiple choice", () => {
  const both = q("q-both-mcq"); // answer "$x = 3$", option B
  it("refuses a hint that quotes the right option or names its letter", () => {
    for (const hint of ["It is x = 3.", "The answer is $x = 3$", "Choose B", "the answer is (B)", "Option B.", "B is correct"]) {
      expect(leaksAnswer(hint, both), hint).toBe(true);
    }
  });
  it("allows a hint about the method, and a wrong option's letter or text", () => {
    for (const hint of ["Subtract 2x from both sides first.", "Option A divides before collecting the x terms.", "x = 9 comes from dividing too early."]) {
      expect(leaksAnswer(hint, both), hint).toBe(false);
    }
  });
  it("handles an option written as a sentence", () => {
    const first = q("q-two-first-step");
    expect(leaksAnswer("You should add 7 to both sides.", first)).toBe(true);
    expect(leaksAnswer("Undo the subtraction that is attached to 4x.", first)).toBe(false);
    expect(leaksAnswer("The answer: Add 7 to both sides", first)).toBe(true);
  });
});

describe("leaksAnswer: written answers", () => {
  const ages = q("q-word-ages");
  const explain = q("q-one-explain");
  it("refuses copying the key's final statement or a long run of it", () => {
    expect(leaksAnswer("Then b = 9 and Asha is 22.", ages)).toBe(true);
    expect(leaksAnswer("Remember: subtracting 6 undoes the + 6, and doing it to both sides keeps the equation balanced, so x = 9.", explain)).toBe(true);
    expect(leaksAnswer("doing it to both sides keeps the equation balanced", explain)).toBe(true);
  });
  it("allows a nudge", () => {
    expect(leaksAnswer("Think of the equation as a balance. What must you do if you change one side?", explain)).toBe(false);
    expect(leaksAnswer("Write the total as an equation using the same letter.", ages)).toBe(false);
  });
});

describe("the sample pack's own hint ladders", () => {
  it("never contain their question's answer", () => {
    for (const question of pack.questions) {
      for (const hint of question.hintLadder) expect(leaksAnswer(hint, question), `${question.id}: ${hint}`).toBe(false);
    }
  });
});

describe("chooseHint", () => {
  const taxi = q("q-word-taxi");
  it("uses the device's hint when it is safe", () => {
    expect(chooseHint(taxi, 0, "Start by taking the fixed fee off 126.")).toEqual({ text: "Start by taking the fixed fee off 126.", fellBack: false, rung: null });
  });
  it("falls back to the next ladder hint when the device's hint leaks", () => {
    const chosen = chooseHint(taxi, 1, "You get 8 kilometres.");
    expect(chosen).toEqual({ text: taxi.hintLadder[1], fellBack: true, rung: 1 });
  });
  it("falls back when there is no device hint", () => {
    expect(chooseHint(taxi, 0, null)).toEqual({ text: taxi.hintLadder[0], fellBack: true, rung: 0 });
    expect(chooseHint(taxi, 0, "   ")).toEqual({ text: taxi.hintLadder[0], fellBack: true, rung: 0 });
  });
  it("skips a pack hint that itself leaks, and returns null when nothing safe is left", () => {
    const bad = { ...taxi, hintLadder: ["The answer is 8", "Divide 96 by 12 to get 8"] };
    expect(chooseHint(bad, 0, "It is 8")).toBeNull();
    const mixed = { ...taxi, hintLadder: ["The answer is 8", "Take the fee away first"] };
    expect(chooseHint(mixed, 0, "8!")).toEqual({ text: "Take the fee away first", fellBack: true, rung: 1 });
  });
  it("returns null when the ladder is used up", () => {
    expect(chooseHint(taxi, 3, "8")).toBeNull();
  });
});
