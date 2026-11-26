import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ auth: { status: "loading", user: null } as { status: string; user: { uid: string } | null }, stores: [] as string[] }));

vi.mock("@/auth/AuthProvider", () => ({ useAuth: () => h.auth }));
vi.mock("./store", () => ({
  deviceId: () => "d",
  learnerStorage: (uid: string) => {
    h.stores.push(uid);
    return { events: { uid }, snapshots: {} };
  },
}));

import { useStudyDeps } from "./useStudyDeps";

const deps = () => renderHook(() => useStudyDeps());

describe("study deps and the sign-in state", () => {
  beforeEach(() => {
    h.stores = [];
  });

  it("a plain reload: not settled (writes refused) until the account is known, then that account's store", () => {
    h.auth = { status: "loading", user: null };
    const view = deps();
    expect(view.result.current.settled).toBe(false);
    expect((view.result.current.events as unknown as { uid: string }).uid).toBe("local");
    h.auth = { status: "ready", user: { uid: "alice" } };
    view.rerender();
    expect(view.result.current.settled).toBe(true);
    expect((view.result.current.events as unknown as { uid: string }).uid).toBe("alice");
  });

  it("a shared device, A then B: B never writes into A's store", () => {
    h.auth = { status: "ready", user: { uid: "alice" } };
    const view = deps();
    // A signs out: loading, no user. Nothing is settled, and the guess is not A's uid.
    h.auth = { status: "loading", user: null };
    view.rerender();
    expect(view.result.current.settled).toBe(false);
    h.auth = { status: "ready", user: { uid: "bob" } };
    view.rerender();
    expect(view.result.current.settled).toBe(true);
    expect((view.result.current.events as unknown as { uid: string }).uid).toBe("bob");
  });

  it("an expired session: the app goes to a guest, whose store is used only once that guest exists", () => {
    h.auth = { status: "loading", user: null };
    const view = deps();
    expect(view.result.current.settled).toBe(false);
    h.auth = { status: "ready", user: { uid: "guest-1" } };
    view.rerender();
    expect(view.result.current.settled).toBe(true);
    expect((view.result.current.events as unknown as { uid: string }).uid).toBe("guest-1");
  });

  it("without Firebase, or after a failed guest start, the device's own local store is final", () => {
    for (const status of ["unconfigured", "error"]) {
      h.auth = { status, user: null };
      const view = deps();
      expect(view.result.current.settled).toBe(true);
      expect((view.result.current.events as unknown as { uid: string }).uid).toBe("local");
    }
  });
});
