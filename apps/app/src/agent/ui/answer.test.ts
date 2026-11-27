import { describe, expect, it } from "vitest";
import { groupRefs, linkRefs } from "./Answer";

const refs = [
  { label: "P1", title: "Turing Post", sourceId: "s1", quote: "a" },
  { label: "P2", title: "Turing Post", sourceId: "s1", quote: "b" },
  { label: "P3", title: "My notes", sourceId: "s2", quote: "c" },
  { label: "W1", title: "UE 5.8", url: "https://dev.epicgames.com/ue58" },
];

describe("answer citations", () => {
  it("links marks, keeps side-by-side marks apart, and drops unknown ones", () => {
    expect(linkRefs("Fast [P1][P2]. New [W1]. Made up [P9].", refs, "sources-m1")).toBe('Fast [P1](#sources-m1 "Turing Post") [P2](#sources-m1 "Turing Post"). New [W1](https://dev.epicgames.com/ue58 "UE 5.8"). Made up .');
  });

  it("gives one chip per library source and one per web page", () => {
    expect(groupRefs(refs).map((g) => g.refs.map((r) => r.label))).toEqual([["P1", "P2"], ["P3"], ["W1"]]);
  });
});
