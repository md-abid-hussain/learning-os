import "fake-indexeddb/auto";
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/auth/AuthProvider", () => ({ useAuth: () => ({ user: { uid: "guest-1" }, status: "signed-in" }) }));

import { db } from "./db";
import { useHomeModel, useSeed } from "./hooks";

/** A first visit shows a real empty Home: no sample courses are seeded. Until the start-up clean-up has run, Home stays loading. */
describe("Home on a first visit", () => {
  it("stays loading until the start-up clean-up has run, then shows an empty Home (no samples)", async () => {
    await db.courses.clear();
    await db.kv.clear();
    const { result } = renderHook(() => ({ model: useHomeModel() }));
    await new Promise((r) => setTimeout(r, 50));
    expect(result.current.model).toBeUndefined();
    renderHook(() => useSeed());
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    await waitFor(() => expect(result.current.model).toBeDefined());
    expect(result.current.model!.next).toBeNull();
    expect(await db.courses.count()).toBe(0);
  });
});
