import { PackSchema } from "@learning-os/schema";
import { describe, expect, it } from "vitest";
import sample from "./fixtures/sample-math-8.json";
import { markMcq, markNumeric, numbersMatch, optionLetter, parseAnswer, parseAnswerNumber } from "./marking";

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
    for (const text of ["5 or", "5 and", "5 nor", "5 or 6", "5 is", "5 and so", "12 apples and pears", "5 m or 6"]) expect(parseAnswerNumber(text), text).toBeNull();
    expect(markNumeric({ answer: "5" }, "5 or").outcome).toBe("incorrect");
    expect(markNumeric({ answer: "5" }, "5 cm").outcome).toBe("correct");
  });

  it("reads compound units however they are joined, as keys and as answers", () => {
    for (const text of ["24 kN·m", "24 kN⋅m", "24 kN m", "24 kN*m", "24 kN.m", "24 kN-m", "24 kNm", "24kN·m", "$24\\,\\text{kN}\\cdot\\text{m}$", "$24\\ \\mathrm{kN\\cdot m}$", "24 \\text{ kN·m}"]) {
      expect(parseAnswer(text), text).toEqual({ value: 24, unit: "knm" });
    }
    expect(parseAnswer("9.81 m/s^2")).toEqual({ value: 9.81, unit: "m/s^2" });
    expect(parseAnswer("9.81 m/s²")).toEqual({ value: 9.81, unit: "m/s²" });
    expect(parseAnswer("1.2 kg·m/s^2")).toEqual({ value: 1.2, unit: "kgm/s^2" });
    expect(parseAnswer("-6 kN/m")).toEqual({ value: -6, unit: "kn/m" });
    expect(parseAnswer("$3\\times 10^{8}$ m/s")).toEqual({ value: 3e8, unit: "m/s" });
    expect(parseAnswer("9.81 m s^-2")).toEqual({ value: 9.81, unit: "ms^-2" });
  });

  it("still reads a LaTeX thousands separator, and single or a/b units with A or in, as before", () => {
    expect(parseAnswer("$1\\,200$")).toEqual({ value: 1200, unit: null });
    expect(parseAnswer("$12\\,500$ N")).toEqual({ value: 12500, unit: "n" });
    expect(markNumeric({ answer: "$1\\,200$" }, "1,200").outcome).toBe("correct");
    expect(parseAnswer("3 A/m")).toEqual({ value: 3, unit: "a/m" });
    expect(parseAnswer("2 in^2")).toEqual({ value: 2, unit: "in^2" });
  });

  it("does not read words or an expression after a number as a compound unit", () => {
    for (const text of ["5 maybe six", "5 plus x", "5 because gravity pulls", "3x-5", "3x-y", "2x \\cdot y", "2x · y", "5 m and 6"]) {
      expect(parseAnswer(text), text).toBeNull();
      expect(markNumeric({ answer: text.startsWith("2") ? "2" : text.startsWith("3") ? "3" : "5" }, text).outcome, text).toBe("incorrect");
    }
  });

  it("marks a kN·m key right for the number, or the number with the unit written any way, and wrong for another unit", () => {
    const key = { answer: "24 kN·m" };
    for (const right of ["24", "24 kN·m", "24 kN m", "24 kNm", "24 kN*m", "24 KN.M", "24.0 kN-m", "24 kN - m"]) expect(markNumeric(key, right).outcome, right).toBe("correct");
    for (const wrong of ["24 kN", "24 N·m", "24 kN/m", "20 kN·m", "-24 kN·m"]) expect(markNumeric(key, wrong).outcome, wrong).toBe("incorrect");
    expect(markNumeric(key, "24 kN·m or 25").detail).toBe("no-number");
  });

  it("reads every key of a real structures unit, so each is marked right for itself and for its bare number", () => {
    const keys = ["13 kN", "24 kN·m", "-15 kN", "6 kN", "-6 kN/m", "20 kN·m", "16.67 kN", "-12 kN·m", "3.75 m", "4 m", "5 kN·m", "8.8 kN"];
    for (const answer of keys) {
      const parsed = parseAnswer(answer);
      expect(parsed, answer).not.toBeNull();
      expect(markNumeric({ answer }, answer).outcome, answer).toBe("correct");
      expect(markNumeric({ answer }, String(parsed!.value)).outcome, answer).toBe("correct");
    }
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
