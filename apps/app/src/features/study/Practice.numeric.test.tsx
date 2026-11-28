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

/** Opens the practice set and moves on until a numeric question is showing. */
const openAtNumber = () => {
  render(
    <MotionProvider initial="off">
      <MemoryRouter initialEntries={["/study/p/practice/one-step-equations"]}>
        <Routes>
          <Route path="/study/p/practice/:setId" element={<Practice />} />
        </Routes>
      </MemoryRouter>
    </MotionProvider>,
  );
  for (let i = 0; i < 12 && !screen.queryByText("Number"); i += 1) {
    fireEvent.click(screen.getByRole("button", { name: /Show the answer/ }));
    fireEvent.click(screen.getByRole("button", { name: /Next question|Finish/ }));
  }
  return screen.getByRole("textbox", { name: /answer/i });
};

describe("a wrong number", () => {
  it("says so on screen, and the message goes as soon as the answer is edited", async () => {
    const input = openAtNumber();
    fireEvent.change(input, { target: { value: "987654" } });
    fireEvent.click(screen.getByRole("button", { name: "Check" }));
    expect(await screen.findByText(/Not quite\. Try again, ask for a hint, or show the answer\./)).toBeTruthy();
    fireEvent.change(input, { target: { value: "98765" } });
    expect(screen.queryByText(/Not quite\. Try again/)).toBeNull();
    // The same wrong number again: the message comes back.
    fireEvent.change(input, { target: { value: "987654" } });
    fireEvent.click(screen.getByRole("button", { name: "Check" }));
    expect(await screen.findByText(/Not quite\. Try again, ask for a hint, or show the answer\./)).toBeTruthy();
  });
});
