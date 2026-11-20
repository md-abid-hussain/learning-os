import { PackSchema } from "@learning-os/schema";
import { describe, expect, it } from "vitest";
import sample from "@/packs/samples/sample-math-8.json";
import { SET_SIZE, buildSet } from "./practiceSet";
import { event, stateFrom } from "./testing";

const pack = PackSchema.parse(sample);

describe("buildSet", () => {
  it("takes one concept's questions, or the whole pack when no set is named", () => {
    const concept = buildSet(pack, stateFrom([]), "two-step-equations")!;
    expect(concept.title).toBe("Solving two-step equations");
    expect(concept.questions.map((q) => q.id)).toEqual(["q-two-numeric", "q-two-first-step", "q-two-fraction"]);
    const all = buildSet(pack, stateFrom([]), undefined)!;
    expect(all.title).toBe("Linear equations");
    expect(all.questions).toHaveLength(SET_SIZE);
  });

  it("returns nothing for a concept that is not in the pack", () => {
    expect(buildSet(pack, stateFrom([]), "no-such-concept")).toBeNull();
  });

  it("puts questions never answered first, then missed ones, then ones answered right", () => {
    const state = stateFrom([
      event({ type: "answered", conceptId: "two-step-equations", questionId: "q-two-numeric", outcome: "correct", ts: 1000 }),
      event({ type: "answered", conceptId: "two-step-equations", questionId: "q-two-first-step", outcome: "incorrect", ts: 2000 }),
    ]);
    expect(buildSet(pack, state, "two-step-equations")!.questions.map((q) => q.id)).toEqual(["q-two-fraction", "q-two-first-step", "q-two-numeric"]);
  });

  it("is the same set however many times it is asked for with the same state", () => {
    const state = stateFrom([event({ type: "explained", conceptId: "variables-expressions", ts: 1000 })]);
    expect(buildSet(pack, state, undefined)!.questions.map((q) => q.id)).toEqual(buildSet(pack, state, undefined)!.questions.map((q) => q.id));
  });
});
