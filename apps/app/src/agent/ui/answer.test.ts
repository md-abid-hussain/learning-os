import { describe, expect, it } from "vitest";
import { groupRefs, linkRefs, numberRefs } from "./Answer";

const refs = [
  { label: "P1", title: "Turing Post", sourceId: "s1", quote: "a" },
  { label: "P2", title: "Turing Post", sourceId: "s1", quote: "b" },
  { label: "P3", title: "My notes", sourceId: "s2", quote: "c" },
  { label: "W1", title: "UE 5.8", url: "https://dev.epicgames.com/ue58" },
];

describe("answer citations", () => {
  it("numbers each source once, in chip order", () => {
    expect([...numberRefs(refs)]).toEqual([
      ["P1", 1],
      ["P2", 1],
      ["P3", 2],
      ["W1", 3],
    ]);
  });

  it("links marks as numbers, each number once in a run, and drops unknown ones", () => {
    expect(linkRefs("Fast [P1][P2]. Notes [P3] [W1]. New [W1]. Made up [P9].", refs, "sources-m1")).toBe(
      'Fast [1](#sources-m1 "Turing Post"). Notes [2](#sources-m1 "My notes") [3](https://dev.epicgames.com/ue58 "UE 5.8"). New [3](https://dev.epicgames.com/ue58 "UE 5.8"). Made up .',
    );
  });

  it("gives one chip per library source and one per web page", () => {
    expect(groupRefs(refs).map((g) => g.refs.map((r) => r.label))).toEqual([["P1", "P2"], ["P3"], ["W1"]]);
  });
});
