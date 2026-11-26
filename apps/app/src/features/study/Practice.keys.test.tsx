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

const openAtChoice = () => {
  render(
    <MotionProvider initial="off">
      <MemoryRouter initialEntries={["/study/p/practice/one-step-equations"]}>
        <Routes>
          <Route path="/study/p/practice/:setId" element={<Practice />} />
        </Routes>
      </MemoryRouter>
    </MotionProvider>,
  );
  for (let i = 0; i < 8 && !screen.queryAllByRole("radio").length; i += 1) {
    fireEvent.click(screen.getByRole("button", { name: /Show the answer/ }));
    fireEvent.click(screen.getByRole("button", { name: /Next question|Finish/ }));
  }
  return screen.getByRole("radiogroup", { name: "Answers" });
};

describe("the answer choices are a radio group (S3.5)", () => {
  it("has one tab stop: the first option until one is chosen, then the chosen one", () => {
    const group = openAtChoice();
    const radios = screen.getAllByRole("radio");
    expect(radios.filter((r) => r.tabIndex === 0)).toHaveLength(1);
    expect(radios[0]!.tabIndex).toBe(0);
    fireEvent.keyDown(group, { key: "ArrowDown" });
    expect(radios.filter((r) => r.tabIndex === 0)).toEqual([radios[1]]);
  });

  it("arrow keys move and choose, wrapping at both ends", () => {
    const group = openAtChoice();
    const radios = screen.getAllByRole("radio");
    fireEvent.keyDown(group, { key: "ArrowDown" });
    expect(radios[1]!.getAttribute("aria-checked")).toBe("true");
    fireEvent.keyDown(group, { key: "ArrowUp" });
    fireEvent.keyDown(group, { key: "ArrowUp" });
    expect(radios[radios.length - 1]!.getAttribute("aria-checked")).toBe("true");
    fireEvent.keyDown(group, { key: "ArrowRight" });
    expect(radios[0]!.getAttribute("aria-checked")).toBe("true");
  });

  it("A to D choose an option directly, and a letter past the last option does nothing", () => {
    const group = openAtChoice();
    const radios = screen.getAllByRole("radio");
    fireEvent.keyDown(group, { key: "c" });
    expect(radios[2]!.getAttribute("aria-checked")).toBe("true");
    fireEvent.keyDown(group, { key: "B" });
    expect(radios[1]!.getAttribute("aria-checked")).toBe("true");
    fireEvent.keyDown(group, { key: "z" });
    expect(radios[1]!.getAttribute("aria-checked")).toBe("true");
  });

  it("Enter checks the chosen answer, and does nothing with none chosen", () => {
    const group = openAtChoice();
    fireEvent.keyDown(group, { key: "Enter" });
    expect(screen.queryByText("Correct.") ?? screen.queryByText("Not quite.")).toBeNull();
    fireEvent.keyDown(group, { key: "a" });
    fireEvent.keyDown(group, { key: "Enter" });
    expect(screen.queryByText("Correct.") ?? screen.queryByText("Not quite.")).toBeTruthy();
  });
});
