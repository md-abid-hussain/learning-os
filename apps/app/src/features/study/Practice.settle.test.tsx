// @vitest-environment jsdom
import { PackSchema } from "@learning-os/schema";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MotionProvider } from "@/lib/motion";
import sample from "./lib/fixtures/sample-math-8.json";
import { stateFrom } from "./lib/testing";

const pack = PackSchema.parse(sample);
const h = vi.hoisted(() => ({ record: vi.fn(async (_e: unknown) => ({})), first: null as unknown, cloud: null as unknown }));
const TRACE = { taskId: "t", kind: "grade", target: "device", plannedTarget: "device", mode: "PREFER_ON_DEVICE", modelClass: "fast", reason: "device-ready", chunked: false, fellBack: false, startedAt: 0, firstChunkMs: 100, latencyMs: 200, inTokensEst: 1, outTokensEst: 1 };

vi.mock("./lib/useStudyDeps", () => ({ useUid: () => "test-uid" }));
vi.mock("./PackLayout", () => ({ usePack: () => ({ pack, base: "/study/p", state: stateFrom([]), record: h.record }) }));
vi.mock("@/kernel/runtime", () => ({ trackedKernel: () => null, getKernel: () => null, useRuntime: () => ({ online: true, device: "ready" }) }));
vi.mock("@/features/voice/MicButton", () => ({ MicButton: () => null }));
vi.mock("./lib/useGrader", async () => {
  const React = await import("react");
  return {
    useGrader: () => {
      const [ui, setUi] = React.useState<unknown>({ status: "idle" });
      const show = (grade: { outcome: string }) => setUi({ status: "graded", grade, trace: TRACE, cloud: "idle" });
      return {
        ui,
        grade: async () => {
          show(h.first as { outcome: string });
          return h.first;
        },
        checkInCloud: async () => {
          show(h.cloud as { outcome: string });
          return h.cloud;
        },
        reset: () => setUi({ status: "idle" }),
      };
    },
  };
});

import { Component as Practice } from "./Practice";

const grade = (over: object) => ({ criteria: [{ id: "c1", description: "States the idea", available: 2, marks: 0, status: "missed", reason: "Not there." }], earned: 0, available: 2, feedback: "Try again.", confidence: 0.9, outcome: "incorrect", lowConfidence: false, ...over });
const drafts = () => Object.keys(localStorage).filter((k) => k.startsWith("learningOs.draft.v2.test-uid."));
const types = () => h.record.mock.calls.map((c) => (c[0] as { type: string }).type);

function openWritten() {
  render(
    <MotionProvider initial="off">
      <MemoryRouter initialEntries={["/study/p/practice/one-step-equations"]}>
        <Routes>
          <Route path="/study/p/practice/:setId" element={<Practice />} />
        </Routes>
      </MemoryRouter>
    </MotionProvider>,
  );
  for (let i = 0; i < 8 && !screen.queryByLabelText("Your answer, in your own words"); i += 1) {
    fireEvent.click(screen.getByRole("button", { name: /Show the answer/ }));
    fireEvent.click(screen.getByRole("button", { name: /Next question|Finish/ }));
  }
  h.record.mockClear();
  fireEvent.change(screen.getByLabelText("Your answer, in your own words"), { target: { value: "my draft answer" } });
}
const check = async () => {
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Check" })));
  await waitFor(() => screen.getByText("Try again."));
};

beforeEach(() => {
  localStorage.clear();
  h.record.mockClear();
  h.first = grade({});
  h.cloud = grade({ outcome: "correct", earned: 2, confidence: 0.95 });
});
afterEach(cleanup);

describe("a hint asked for after the grade (MD-432)", () => {
  it("is shown but writes no hint_used event, because the answer is already written", async () => {
    openWritten();
    await check();
    expect(types()).toEqual(["answered"]);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Hint for my answer" })));
    await waitFor(() => expect(screen.queryByText("Writing a hint…")).toBeNull());
    expect(screen.getByLabelText("Hints") || screen.getByText(/no more hints/)).toBeTruthy();
    expect(types()).toEqual(["answered"]);
  });
});

describe("every way of settling a written answer clears its draft", () => {
  it("keeps the draft while it is being written", () => {
    openWritten();
    expect(drafts()).toHaveLength(1);
  });
  it("a confident grade", async () => {
    openWritten();
    await check();
    expect(types()).toContain("answered");
    expect(drafts()).toHaveLength(0);
  });
  it("a low-confidence grade keeps the draft until it is written, then clears it on Next", async () => {
    h.first = grade({ lowConfidence: true, confidence: 0.3 });
    openWritten();
    await check();
    expect(types()).not.toContain("answered");
    expect(drafts()).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: /Next question|Finish/ }));
    expect(types()).toContain("answered");
    expect(drafts()).toHaveLength(0);
  });
  it("a low-confidence grade is written, and its draft cleared, when the learner leaves", async () => {
    h.first = grade({ lowConfidence: true, confidence: 0.3 });
    openWritten();
    await check();
    expect(drafts()).toHaveLength(1);
    cleanup();
    expect(types()).toContain("answered");
    expect(drafts()).toHaveLength(0);
  });
  it("a cloud regrade", async () => {
    h.first = grade({ lowConfidence: true, confidence: 0.3 });
    openWritten();
    await check();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Check with the cloud" })));
    await waitFor(() => expect(drafts()).toHaveLength(0));
    expect(types()).toEqual(["answered"]);
  });
  it("showing the answer", () => {
    openWritten();
    fireEvent.click(screen.getByRole("button", { name: /Show the answer/ }));
    expect(types()).toContain("solution_viewed");
    expect(drafts()).toHaveLength(0);
  });
});
