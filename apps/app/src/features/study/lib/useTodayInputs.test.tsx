// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ uid: "local", release: null as null | (() => void) }));
vi.mock("./useStudyDeps", () => ({ useStudyDeps: () => ({}), useUid: () => h.uid }));
vi.mock("./usePacks", () => ({ useAllPacks: () => [{ pack: { id: "p" }, row: { courseId: "c" } }] }));
vi.mock("./learner", () => ({
  onStudyEvent: () => () => {},
  loadStudyState: vi.fn(async (key: string) => {
    if (key.includes("u1")) await new Promise<void>((r) => (h.release = r));
    return { key };
  }),
}));
vi.mock("./store", () => ({ packKeyFor: (uid: string, id: string) => `${uid}:${id}` }));

import { useTodayInputs } from "./useTodayInputs";

describe("Today's inputs while sign-in finishes", () => {
  it("do not show the first (local) person's state as the account's", async () => {
    const { result, rerender } = renderHook(() => useTodayInputs());
    await waitFor(() => expect(result.current).toBeDefined());
    expect(result.current![0]!.state).toMatchObject({ key: "local:p" });
    h.uid = "u1";
    rerender();
    // The account's state is still being read: nothing is shown rather than the local one.
    expect(result.current).toBeUndefined();
    await waitFor(() => expect(h.release).not.toBeNull());
    await act(async () => h.release!());
    await waitFor(() => expect(result.current?.[0]?.state).toMatchObject({ key: "u1:p" }));
  });
});
