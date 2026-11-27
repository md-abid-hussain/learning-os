// @vitest-environment jsdom
import { StructuredOutputError } from "@learning-os/kernel";
import { PackSchema } from "@learning-os/schema";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MotionProvider } from "@/lib/motion";
import sample from "./lib/fixtures/sample-math-8.json";
import { stateFrom } from "./lib/testing";

const pack = PackSchema.parse(sample);
const h = vi.hoisted(() => ({ fail: null as unknown }));
vi.mock("./PackLayout", () => ({ usePack: () => ({ pack, base: "/study/p", state: stateFrom([]), record: vi.fn(async () => ({})) }) }));
vi.mock("@/kernel/runtime", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  trackedKernel: () => ({ plan: () => ({ action: "run", target: "device" }) }),
  getKernel: () => null,
  useRuntime: () => ({ online: true, device: "ready", queue: [] }),
  cancelQueued: vi.fn(),
  onQueuedJobDone: () => () => {},
}));
vi.mock("@/features/voice/MicButton", () => ({ MicButton: () => null }));
vi.mock("./lib/teachback", async (original) => ({ ...(await original<typeof import("./lib/teachback")>()), checkExplanation: async () => { throw h.fail; }, warmTeachBack: async () => undefined }));

import { Component } from "./TeachBack";

afterEach(cleanup);
const open = () =>
  render(
    <MotionProvider initial="off">
      <MemoryRouter initialEntries={["/study/p/learn/variables-expressions/teach-back"]}>
        <Routes>
          <Route path="/study/p/learn/:conceptId/teach-back" element={<Component />} />
        </Routes>
      </MemoryRouter>
    </MotionProvider>,
  );

describe("a check that came back unreadable", () => {
  it("says so, instead of 'That did not work'", async () => {
    h.fail = new StructuredOutputError("SCHEMA_MISMATCH", "key point 3 is missing", "{}", 2, []);
    open();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "A variable stands for a number we do not know yet, and an expression has no equals sign." } });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Check" })));
    await waitFor(() => screen.getByRole("alert"));
    expect(screen.getByRole("alert").textContent).toMatch(/could not be read, twice/);
  });
  it("keeps the plain line for any other failure", async () => {
    h.fail = new Error("boom");
    open();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "A variable stands for a number we do not know yet, and an expression has no equals sign." } });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Check" })));
    await waitFor(() => screen.getByRole("alert"));
    expect(screen.getByRole("alert").textContent).toMatch(/That did not work/);
  });
});
