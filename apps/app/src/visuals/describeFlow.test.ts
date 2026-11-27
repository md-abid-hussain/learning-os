import { describe, expect, it } from "vitest";
import { describeFlow } from "./describeFlow";

const node = (id: string, label: string) => ({ id, label, kind: "step" as const });

describe("describeFlow", () => {
  it("says each link with its label, then steps with no link", () => {
    const lines = describeFlow({
      nodes: [node("a", "Rain falls"), node("b", "River fills"), node("c", "Sea"), node("d", "Cloud")],
      edges: [
        { from: "a", to: "b", label: "runs off" },
        { from: "b", to: "c" },
      ],
    });
    expect(lines).toEqual(["Rain falls leads to River fills (runs off).", "River fills leads to Sea.", "Cloud is not linked to the others."]);
  });

  it("skips a link to a step that is not there", () => {
    expect(describeFlow({ nodes: [node("a", "One")], edges: [{ from: "a", to: "zzz" }] })).toEqual(["One is not linked to the others."]);
  });
});
