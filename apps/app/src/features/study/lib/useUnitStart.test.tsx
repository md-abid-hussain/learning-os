import "fake-indexeddb/auto";
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PackSchema } from "@learning-os/schema";
import gettysburg from "../../../../../../samples/packs/gettysburg-address-argon.pack.json";
import { useUnitStart } from "./useUnitStart";

vi.mock("@/auth/AuthProvider", () => ({ useAuth: () => ({ status: "ready", isGuest: true, user: { uid: "guest-test" } }) }));

const pack = PackSchema.parse(gettysburg);

describe("useUnitStart", () => {
  it("is null until progress is read, then a fresh unit says Start and goes to its first lesson, not to Today", async () => {
    const { result } = renderHook(() => useUnitStart(pack));
    expect(result.current).toBeNull();
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current!.label).toBe("Start");
    expect(result.current!.to).toContain(`/study/${pack.id}`);
    expect(result.current!.to).not.toBe("/study");
  });

  it("has nothing for no pack", () => {
    const { result } = renderHook(() => useUnitStart(undefined));
    expect(result.current).toBeNull();
  });
});
