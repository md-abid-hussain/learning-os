// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import type { Task } from "@learning-os/kernel";
import { describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ finish: null as null | (() => void) }));
vi.mock("./runtime", () => ({
  getKernel: () => ({ plan: () => ({ action: "run", target: "cloud" }) }),
  runTask: (task: Task) =>
    new Promise((resolve) => {
      task.onWait?.({ reason: "fallback" });
      h.finish = () => resolve({ status: "done", text: "answer", trace: { target: "device" }, groundingSources: [] });
    }),
}));

import { cloudDidNotAnswer, isFallback } from "./fallbackNote";
import { useKernelRun } from "./useKernelRun";

describe("the cloud did not answer (MD-440)", () => {
  it("reads only the fallback wait", () => {
    expect(isFallback({ reason: "fallback" })).toBe(true);
    expect(isFallback({ reason: "retry", delayMs: 1 })).toBe(false);
    expect(isFallback(undefined)).toBe(false);
    expect(cloudDidNotAnswer("Marking")).toBe("The cloud didn't answer. Marking on this device…");
  });
  it("tells a screen using useKernelRun that the device is answering instead", async () => {
    const { result } = renderHook(() => useKernelRun());
    void act(() => void result.current.run({ kind: "explain", parts: [] } as unknown as Task));
    await waitFor(() => expect(result.current.state.fellBack).toBe(true));
    expect(result.current.state.plannedTarget).toBe("device");
    await act(async () => h.finish?.());
    await waitFor(() => expect(result.current.state.status).toBe("done"));
    expect(result.current.state.fellBack).toBeUndefined();
  });
});
