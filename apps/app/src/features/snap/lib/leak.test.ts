import { describe, expect, it } from "vitest";
import { FALLBACK_HINTS, fallbackHint, stateFinalAnswer } from "./leak";

// The sample problem is 3(x − 2) + 4 = 19, whose answer is x = 7.
describe("stateFinalAnswer", () => {
  it.each([
    "The brackets are wrapped around x − 2. Before you expand them, could you undo the + 4 first?",
    "Take 4 from both sides: 3(x − 2) = 15. Now what is multiplying the bracket?",
    "Try dividing both sides by 3 and see what is left on the left-hand side.",
    "Write $3(x - 2) = 15$ and think about which operation undoes the multiplication.",
    "Notice the units: the speed is given in km/h but the time is in minutes.",
    "Check that 2x + 1 is the same shape as the expression in the question.",
    "Take 4 from both sides and you get 3(x − 2) = 15. What undoes the 3?",
    "Add them, then you get 2 equations in 2 unknowns.",
    "You end up with 3 steps to follow.",
    "We get 2 triangles that share a side.",
    "Subtracting gives you 15 on the right, then divide: 15 / 3.",
  ])("lets a hint that only points the way through: %s", (hint) => {
    expect(stateFinalAnswer(hint)).toBe(false);
  });

  it.each([
    "So x = 7.",
    "The answer is 7.",
    "The solution is $x = 7$, which you can check by putting it back.",
    "Finally x equals 7.",
    "Check: 3(7 − 2) + 4 = 3 × 5 + 4 = 19.",
    "Do 3 × 5 + 4 = 19 to see that it works.",
    "The value of x is 7.",
    "$y = -2.5$ is what you should find.",
    "So the result is 24 m/s.",
    "Do that and so you get 19.",
    "Add them and you end up with 19.",
    "That gives you 7 in the end.",
    "It comes to 7 m/s.",
    "Which gives 7.",
    "You'll get 19.",
    "That's 19 in total.",
    "It equals 19.",
    "This makes 19.",
  ])("refuses a hint that states the final answer: %s", (hint) => {
    expect(stateFinalAnswer(hint)).toBe(true);
  });

  it("does not take an expression for an answer", () => {
    expect(stateFinalAnswer("Start from y = 2x + 1 and put in the value you are given.")).toBe(false);
    expect(stateFinalAnswer("Take 4 from both sides: 3(x − 2) + 4 − 4 = 19 − 4.")).toBe(false);
  });

  it("also refuses the worked answer once it is known", () => {
    expect(stateFinalAnswer("Think about what you get when the bracket equals 5, then add 2 to 5.", "7")).toBe(false);
    expect(stateFinalAnswer("Add 2 to 5 and you land on 7.", "7")).toBe(true);
    expect(stateFinalAnswer("It comes out as 7 m/s.", "7 m/s")).toBe(true);
  });

  it("treats an empty hint as nothing to refuse", () => {
    expect(stateFinalAnswer("   ")).toBe(false);
  });
});

describe("the fixed fallback hints", () => {
  it("never carry an answer, and there is one for each rung", () => {
    expect(FALLBACK_HINTS).toHaveLength(3);
    for (const hint of FALLBACK_HINTS) expect(stateFinalAnswer(hint)).toBe(false);
    expect(fallbackHint(1)).toBe(FALLBACK_HINTS[0]);
    expect(fallbackHint(9)).toBe(FALLBACK_HINTS[2]);
  });
});
