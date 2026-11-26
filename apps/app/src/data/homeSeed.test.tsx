import "fake-indexeddb/auto";
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { db } from "./db";
import { useHomeModel, useSeed } from "./hooks";

/** A first visit must never show an empty Home: until seeding has finished, the Home model stays "loading". */
describe("Home on a first visit", () => {
  it("stays loading until the sample courses are seeded, then shows them", async () => {
    await db.courses.clear();
    await db.kv.clear();
    const { result } = renderHook(() => ({ model: useHomeModel() }));
    // Courses and jobs have been read (both empty) but nothing has seeded yet: still loading, never "no courses".
    await new Promise((r) => setTimeout(r, 50));
    expect(result.current.model).toBeUndefined();
    renderHook(() => useSeed());
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    await waitFor(() => expect(result.current.model).toBeDefined());
    expect(result.current.model!.next).not.toBeNull();
  });
});
