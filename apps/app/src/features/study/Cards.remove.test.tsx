// @vitest-environment jsdom
import { PackSchema } from "@learning-os/schema";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MotionProvider } from "@/lib/motion";
import sample from "./lib/fixtures/sample-math-8.json";
import { event, stateFrom } from "./lib/testing";

const pack = PackSchema.parse(sample);
const question = pack.questions[0]!;
const conceptId = question.conceptIds[0]!;
const removeCard = vi.fn(async () => ({}));
const record = vi.fn(async () => ({}));
// A miss made a card that is due now.
const state = stateFrom([event({ type: "answered", conceptId, questionId: question.id, outcome: "incorrect", ts: 1_000 })]);
vi.mock("./PackLayout", () => ({ usePack: () => ({ pack, base: "/study/p", state, record, removeCard }) }));

import { Component as Cards } from "./Cards";

afterEach(() => {
  cleanup();
  removeCard.mockClear();
});

describe("the Remove card control", () => {
  it("asks twice: the first press arms it, the second removes that question's card", async () => {
    render(
      <MotionProvider initial="off">
        <MemoryRouter>
          <Cards />
        </MemoryRouter>
      </MotionProvider>,
    );
    const button = await screen.findByRole("button", { name: "Remove card" });
    fireEvent.click(button);
    expect(removeCard).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: "Sure? Remove it" }));
    await waitFor(() => expect(removeCard).toHaveBeenCalledWith(question.id));
    expect(record).not.toHaveBeenCalled();
  });
});
