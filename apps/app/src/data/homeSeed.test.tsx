import "fake-indexeddb/auto";
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/auth/AuthProvider", () => ({ useAuth: () => ({ user: { uid: "guest-1" }, status: "ready" }) }));

import { db } from "./db";
import { sampleUsedBy, useHomeModel, useSeed } from "./hooks";
import { learnerStorage, packKeyFor } from "@/features/study/lib/store";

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

  it("counts a sample as used when the learner model holds events for it, under the key the app files them by", async () => {
    const used = sampleUsedBy("guest-1");
    expect(await used({ id: "linear-equations", packIds: ["linear-equations-argon"] })).toBe(false);
    await learnerStorage("guest-1").db.table("events").add({ id: "e1", packId: packKeyFor("guest-1", "linear-equations-argon"), sent: 0 });
    expect(await used({ id: "linear-equations", packIds: ["linear-equations-argon"] })).toBe(true);
    await learnerStorage("guest-1").db.table("events").add({ id: "e2", packId: "gettysburg-address-argon", sent: 0 });
    expect(await used({ id: "gettysburg", packIds: ["gettysburg-address-argon"] })).toBe(true);
  });
});
