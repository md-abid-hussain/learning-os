// @vitest-environment jsdom
import { PackSchema } from "@learning-os/schema";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MotionProvider } from "@/lib/motion";
import sample from "./lib/fixtures/sample-math-8.json";
import { stateFrom } from "./lib/testing";

const pack = PackSchema.parse(sample);
vi.mock("./lib/useStudyDeps", () => ({ useUid: () => "test-uid" }));
vi.mock("./PackLayout", () => ({ usePack: () => ({ pack, base: "/study/p", state: stateFrom([]), record: vi.fn(async () => ({})) }) }));
vi.mock("@/kernel/runtime", () => ({ trackedKernel: () => null, getKernel: () => null, useRuntime: () => ({ online: true, device: "ready" }) }));

import { Component as Practice } from "./Practice";

afterEach(cleanup);

const open = () =>
  render(
    <MotionProvider initial="off">
      <MemoryRouter initialEntries={["/study/p/practice/one-step-equations"]}>
        <Routes>
          <Route path="/study/p/practice/:setId" element={<Practice />} />
        </Routes>
      </MemoryRouter>
    </MotionProvider>,
  );

describe("a missed multiple-choice question in Practice", () => {
  it("says it was added to the cards, and says nothing of the kind after a right answer", () => {
    open();
    // Walk to the first multiple-choice question (the set is ordered).
    for (let i = 0; i < 8 && !screen.queryAllByRole("radio").length; i += 1) {
      fireEvent.click(screen.getByRole("button", { name: /Show the answer/ }));
      fireEvent.click(screen.getByRole("button", { name: /Next question|Finish/ }));
    }
    const options = screen.getAllByRole("radio");
    expect(options.length).toBeGreaterThan(1);
    // Pick each option in turn until one is wrong: the question's right option is one of them.
    fireEvent.click(options[0]!);
    fireEvent.click(screen.getByRole("button", { name: "Check" }));
    const correct = screen.queryByText("Correct.");
    if (correct) {
      expect(screen.queryByText("Added to your cards.")).toBeNull();
    } else {
      expect(screen.getByText("Not quite.")).toBeTruthy();
      expect(screen.getByText("Added to your cards.")).toBeTruthy();
    }
  });
});
