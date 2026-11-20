import { PackSchema } from "@learning-os/schema";
import { describe, expect, it } from "vitest";
import sample from "@/packs/samples/sample-math-8.json";
import { ANYWAY_LIMIT, cardFace, formatInterval, intervalLabels, sessionCards } from "./cards";
import { event, stateFrom } from "./testing";

const pack = PackSchema.parse(sample);
const NOW = 1_700_000_000_000;
const DAY = 86_400_000;

describe("formatInterval", () => {
  it.each([
    [0, "under a minute"],
    [59_000, "under a minute"],
    [60_000, "1 minute"],
    [10 * 60_000, "10 minutes"],
    [3 * 3_600_000, "3 hours"],
    [3 * DAY, "3 days"],
    [8 * DAY, "8 days"],
    [45 * DAY, "2 months"],
    [400 * DAY, "1 year"],
  ])("%d ms reads as %s", (ms, label) => {
    expect(formatInterval(ms)).toBe(label);
  });
});

const missed = (questionId: string, conceptId: string, ts: number) => event({ type: "answered", conceptId, questionId, outcome: "incorrect", ts });

describe("sessionCards", () => {
  const state = stateFrom([missed("q-one-add", "one-step-equations", NOW - 5 * DAY), missed("q-two-numeric", "two-step-equations", NOW - 2 * DAY)]);

  it("lists the cards due now, most overdue first, with their question and concept", () => {
    const cards = sessionCards(pack, state, NOW, "due");
    expect(cards.map((c) => c.question.id)).toEqual(["q-one-add", "q-two-numeric"]);
    expect(cards[0]!.conceptTitle).toBe("Solving one-step equations");
  });

  it("narrows to one concept", () => {
    expect(sessionCards(pack, state, NOW, "due", "two-step-equations").map((c) => c.question.id)).toEqual(["q-two-numeric"]);
  });

  it("offers the cards not due yet for Review anyway, soonest first, and never the due ones", () => {
    expect(sessionCards(pack, state, NOW - 10 * DAY, "due")).toEqual([]);
    const later = sessionCards(pack, state, NOW - 10 * DAY, "anyway");
    expect(later.map((c) => c.question.id)).toEqual(["q-one-add", "q-two-numeric"]);
    expect(sessionCards(pack, state, NOW, "anyway")).toEqual([]);
    expect(ANYWAY_LIMIT).toBeGreaterThan(0);
  });

  it("leaves out a card whose question is no longer in the pack", () => {
    const gone = stateFrom([missed("q-removed-in-v2", "one-step-equations", NOW - DAY)]);
    expect(sessionCards(pack, gone, NOW, "due")).toEqual([]);
  });
});

describe("intervalLabels", () => {
  it("comes from the scheduler: Again is shortest and Easy is longest", () => {
    const state = stateFrom([missed("q-one-add", "one-step-equations", NOW - DAY)]);
    const card = state.cards["q-one-add"]!;
    const labels = intervalLabels(card, NOW);
    for (const label of Object.values(labels)) expect(label).toMatch(/^(under a minute|\d+ (minute|hour|day|month|year)s?)$/);
    expect(labels.again).toMatch(/minute/);
    expect(labels.easy).toMatch(/day|month/);
  });
});

describe("cardFace", () => {
  it("fronts the question and backs it with the answer key", () => {
    const q = pack.questions.find((x) => x.id === "q-both-mcq")!;
    expect(cardFace(q)).toEqual({ front: q.stem, back: q.answer });
  });
});
