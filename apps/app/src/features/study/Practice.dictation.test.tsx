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
vi.mock("@/features/voice/MicButton", () => ({
  MicButton: ({ label, onText }: { label?: string; onText: (t: string) => void }) => (
    <button type="button" onClick={() => onText("spoken words")}>
      {label}
    </button>
  ),
}));

import { Component as Practice } from "./Practice";

afterEach(cleanup);

const open = (setId: string) =>
  render(
    <MotionProvider initial="off">
      <MemoryRouter initialEntries={[`/study/p/practice/${setId}`]}>
        <Routes>
          <Route path="/study/p/practice/:setId" element={<Practice />} />
        </Routes>
      </MemoryRouter>
    </MotionProvider>,
  );

describe("dictation in Practice", () => {
  it("adds the spoken words to a written answer without replacing what is typed", () => {
    open("one-step-equations");
    // The set is ordered; step through to the written question.
    for (let i = 0; i < 6 && !screen.queryByLabelText("Your answer, in your own words"); i += 1) {
      fireEvent.click(screen.getByRole("button", { name: /Show the answer/ }));
      fireEvent.click(screen.getByRole("button", { name: /Next question|Finish/ }));
    }
    const box = screen.getByLabelText("Your answer, in your own words") as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "Undo the addition first" } });
    fireEvent.click(screen.getByRole("button", { name: "Speak your answer" }));
    expect(box.value).toBe("Undo the addition first spoken words");
  });

  it("offers no microphone on a multiple-choice question", () => {
    open("one-step-equations");
    if (screen.queryByRole("radiogroup", { name: "Answers" })) expect(screen.queryByRole("button", { name: "Speak your answer" })).toBeNull();
  });
});
