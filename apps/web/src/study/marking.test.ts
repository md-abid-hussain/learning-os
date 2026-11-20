import { PackSchema } from "@learning-os/schema";
import { describe, expect, it } from "vitest";
import sample from "@/packs/samples/sample-math-8.json";
import { markMcq, markNumeric, numbersMatch, optionLetter, parseAnswerNumber } from "./marking";

const pack = PackSchema.parse(sample);

describe("parseAnswerNumber", () => {
  it.each([
    ["5", 5],
    ["-3", -3],
    ["−3", -3],
    ["2.5", 2.5],
    ["  14  ", 14],
    ["x = 5", 5],
    ["x=5", 5],
    ["y = -2", -2],
    ["$x = 5$", 5],
    ["1/3", 1 / 3],
    ["-1/2", -0.5],
    ["1,200", 1200],
    ["0,25", 0.25],
    ["3.5 m/s", 3.5],
    ["7 L", 7],
    ["50%", 50],
    ["6.02e23", 6.02e23],
    ["3 x 10^8", 3e8],
    ["5.", 5],
  ])("reads %j as %s", (text, expected) => {
    expect(parseAnswerNumber(text)).toBeCloseTo(expected, 9);
  });

  it.each(["", "five", "3x + 5", "5 or 6", "x", "1/0", "12 apples and 4 pears", "x = ", "5 = 5 = 5", "2 + 3"])("refuses %j", (text) => {
    expect(parseAnswerNumber(text)).toBeNull();
  });
});

describe("units", () => {
  it("marks a different unit wrong, and a missing unit right", () => {
    const key = { answer: "5 m" };
    expect(markNumeric(key, "5 m").outcome).toBe("correct");
    expect(markNumeric(key, "5").outcome).toBe("correct");
    expect(markNumeric(key, "5 M").outcome).toBe("correct");
    for (const wrong of ["5 cm", "5 mm", "5 s", "500 cm", "5 kg"]) expect(markNumeric(key, wrong).outcome, wrong).toBe("incorrect");
    expect(markNumeric({ answer: "8 km" }, "8 kg").outcome).toBe("incorrect");
    expect(markNumeric({ answer: "3.5 m/s" }, "3.5 m/s").outcome).toBe("correct");
    expect(markNumeric({ answer: "3.5 m/s" }, "3.5 km/s").outcome).toBe("incorrect");
  });
  it("does not take a plain word after the number for a unit", () => {
    for (const text of ["5 or", "5 and", "5 nor", "5 or 6", "5 is"]) expect(parseAnswerNumber(text), text).toBeNull();
    expect(markNumeric({ answer: "5" }, "5 or").outcome).toBe("incorrect");
    expect(markNumeric({ answer: "5" }, "5 cm").outcome).toBe("correct");
  });
});

describe("markMcq", () => {
  const question = pack.questions.find((q) => q.id === "q-both-mcq")!;
  it("marks the right option correct and every other option wrong", () => {
    for (const option of question.options!) {
      expect(markMcq(question, option).outcome).toBe(option === question.answer ? "correct" : "incorrect");
    }
  });
  it("marks no choice as wrong", () => {
    expect(markMcq(question, null).outcome).toBe("incorrect");
  });
  it("names options A to D", () => {
    expect([0, 1, 2, 3].map(optionLetter)).toEqual(["A", "B", "C", "D"]);
  });
});

describe("markNumeric", () => {
  const taxi = pack.questions.find((q) => q.id === "q-word-taxi")!;
  it("marks the key right however it is written", () => {
    for (const written of ["8", "8.0", "x = 8", "8 km", " 8 ", "$8$", "16/2", "0008"]) {
      expect(markNumeric(taxi, written), written).toEqual({ outcome: "correct", detail: "match" });
    }
  });
  it("marks a wrong number wrong, and a missing number as no number", () => {
    expect(markNumeric(taxi, "9")).toEqual({ outcome: "incorrect", detail: "different" });
    expect(markNumeric(taxi, "8.5")).toEqual({ outcome: "incorrect", detail: "different" });
    expect(markNumeric(taxi, "eight")).toEqual({ outcome: "incorrect", detail: "no-number" });
    expect(markNumeric(taxi, "")).toEqual({ outcome: "incorrect", detail: "no-number" });
  });
  it("does not accept a line that only contains the key", () => {
    expect(markNumeric(taxi, "3x + 8").outcome).toBe("incorrect");
    expect(markNumeric(taxi, "8 or 9").outcome).toBe("incorrect");
  });
  it("marks every numeric question of the sample pack right for its own key", () => {
    for (const q of pack.questions.filter((x) => x.type === "numeric")) {
      expect(markNumeric(q, q.answer).outcome, q.id).toBe("correct");
    }
  });
  it("compares a key that is not a number as text", () => {
    expect(markNumeric({ answer: "Seven Hundred" }, "seven  hundred").outcome).toBe("correct");
    expect(markNumeric({ answer: "Seven Hundred" }, "seven").outcome).toBe("incorrect");
  });
  it("treats a tiny rounding difference as equal and a visible one as different", () => {
    expect(numbersMatch(0.1 + 0.2, 0.3)).toBe(true);
    expect(numbersMatch(1 / 3, 0.33)).toBe(false);
  });
});
