// @vitest-environment jsdom
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({ getTest: vi.fn() }));
vi.mock("./local", () => ({ getExamStore: () => ({ getTest: store.getTest, putTest: vi.fn() }) }));
vi.mock("./tests", () => ({ getTest: vi.fn(async () => null) }));
vi.mock("@/auth/firebase", () => ({ getServices: () => null }));
vi.mock("../lib/cloudStore", () => ({ downloadPack: vi.fn() }));
vi.mock("../lib/classPacks", () => ({ learnerRepo: () => ({}) }));
const pack = { id: "p", questions: [{ id: "q1" }] };
vi.mock("@/data/db", () => ({ db: { packs: { get: vi.fn(async () => ({ pack })) } } }));

import { useTest } from "./useTest";

const test = { id: "t", packId: "p", version: 1, questionIds: ["q1"], title: "T" };

describe("opening a test after a reload", () => {
  it("shows loading, not 'not on this device', until the person is known", async () => {
    store.getTest.mockResolvedValue(test);
    const { result, rerender } = renderHook(({ uid, known }) => useTest("c", "t", uid, known), { initialProps: { uid: "", known: false } });
    await new Promise((r) => setTimeout(r, 50));
    expect(result.current.status).toBe("loading");
    rerender({ uid: "learner-1", known: true });
    await waitFor(() => expect(result.current.status).toBe("ready"));
  });
  it("still says it is not on this device when a known learner has neither the pack nor the network", async () => {
    store.getTest.mockResolvedValue(test);
    const db = await import("@/data/db");
    (db.db.packs.get as ReturnType<typeof vi.fn>).mockResolvedValueOnce(undefined).mockResolvedValue(undefined);
    const { result } = renderHook(() => useTest("c", "t", "learner-1", true));
    await waitFor(() => expect(result.current.status).toBe("not-downloaded"));
  });
});
