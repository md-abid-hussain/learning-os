import { describe, expect, it } from "vitest";
import { contextFor, isEcho } from "./echo";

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

describe("contextFor (what a reply is checked against)", () => {
  const sent = [
    { label: "P1", passage: { text: "Photosynthesis turns light into sugar inside chloroplasts." } },
    { label: "P2", passage: { text: "Mitochondria release energy from glucose during respiration." } },
    { label: "P3", passage: { text: "Equations balance when both sides change equally." } },
  ];
  it("is the cited passages only, or every passage when the reply cites none or a label that was not sent", () => {
    expect(contextFor("Sugar forms [P1].", sent)).toBe(sent[0]!.passage.text);
    expect(contextFor("See [P2] and [p3].", sent)).toBe(`${sent[1]!.passage.text} ${sent[2]!.passage.text}`);
    expect(contextFor("No citation here.", sent)).toContain("Mitochondria");
    expect(contextFor("Cites [P9].", sent)).toContain("Photosynthesis");
  });
  it("catches an unrelated reply that cites a passage it shares nothing with, which the whole course would have let through", () => {
    const reply = "Wednesday afternoon rainfall across northern provinces exceeded seasonal forecasts considerably [P1].";
    const all = sent.map((s) => s.passage.text).join(" ");
    expect(isBadReply(reply, "How does a plant make sugar?", contextFor(reply, sent))).toBe(true);
    expect(isBadReply("Plants make sugar from light inside chloroplasts [P1], using carbon dioxide and water.", "How does a plant make sugar?", all)).toBe(false);
  });
});
