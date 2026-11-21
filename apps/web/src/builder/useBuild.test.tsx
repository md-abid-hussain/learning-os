// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/ai/runtime", () => ({ getKernel: () => null, getModelRoutes: () => null }));

const { getSnapshot, useBuild } = await import("./runner");

afterEach(cleanup);

describe("useBuild", () => {
  it("returns the same object for a build that has no snapshot yet (React re-renders forever if it does not)", () => {
    expect(getSnapshot("never-seen")).toBe(getSnapshot("never-seen"));
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { result, rerender } = renderHook(() => useBuild("never-seen-2"));
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);
    expect(first).toMatchObject({ active: false, report: null, error: null });
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });
});
