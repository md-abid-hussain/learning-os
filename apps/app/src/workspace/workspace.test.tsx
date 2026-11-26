import { renderHook } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { activeDbName, activeWorkspaceId, BASE_DB, dbNameFor, setActiveWorkspace, setDeviceOwner } from "@/data/device";
import type { Membership } from "./groups";

const auth = { user: { uid: "u1" } as { uid: string } | null, isGuest: false };
const memberships: { groups: Membership[]; status: "loading" | "ready" | "error" } = { groups: [], status: "ready" };
vi.mock("@/auth/AuthProvider", () => ({ useAuth: () => auth }));
vi.mock("./MembershipProvider", () => ({ useMemberships: () => ({ ...memberships, reload() {} }) }));

const klass: Membership = { id: "w_class", name: "Maths class", type: "group", role: "teacher", batchIds: [] };

describe("workspace scoping on the device", () => {
  beforeEach(() => {
    localStorage.clear();
    setDeviceOwner({ uid: "u1", guest: false }, dbNameFor("u1"));
  });

  it("uses the person's own database until a workspace is opened, then one per workspace", () => {
    expect(activeDbName()).toBe(dbNameFor("u1"));
    setActiveWorkspace("u1", "w_class");
    expect(activeWorkspaceId()).toBe("w_class");
    expect(activeDbName()).toBe(`${dbNameFor("u1")}-w-w_class`);
    setActiveWorkspace("u1", null);
    expect(activeDbName()).toBe(dbNameFor("u1"));
  });

  it("never opens a workspace chosen by another person on this browser", () => {
    setActiveWorkspace("u1", "w_class");
    setDeviceOwner({ uid: "u2", guest: false }, dbNameFor("u2"));
    expect(activeWorkspaceId()).toBeNull();
    expect(activeDbName()).toBe(dbNameFor("u2"));
  });

  it("ignores a Personal id or a malformed id, and keeps the plain base name for a first guest", () => {
    setActiveWorkspace("u1", "p_u1");
    expect(activeWorkspaceId()).toBeNull();
    localStorage.setItem("los.workspace", JSON.stringify({ uid: "u1", wid: "../x" }));
    expect(activeWorkspaceId()).toBeNull();
    localStorage.clear();
    expect(activeDbName()).toBe(BASE_DB);
  });

  it("does not remember a workspace database as the person's own", () => {
    setActiveWorkspace("u1", "w_class");
    setDeviceOwner({ uid: "u1", guest: false });
    setActiveWorkspace("u1", null);
    expect(activeDbName()).toBe(dbNameFor("u1"));
    expect(JSON.parse(localStorage.getItem("los.dbByUid") ?? "{}").u1).toBe(dbNameFor("u1"));
  });
});

describe("useWorkspace", () => {
  // Each test imports the hook fresh (module state is read at import). The first import also pays for transforming the module
  // graph, which on a loaded machine (the whole suite runs in parallel workers) can outlast a test's 5 s limit. Doing it here, with
  // a limit of its own, leaves the tests to run against a warm cache.
  beforeAll(async () => {
    await import("./useWorkspace");
  }, 60_000);

  beforeEach(() => {
    localStorage.clear();
    vi.resetModules();
    auth.user = { uid: "u1" };
    auth.isGuest = false;
    memberships.groups = [klass];
    memberships.status = "ready";
    setDeviceOwner({ uid: "u1", guest: false }, dbNameFor("u1"));
  });

  async function load() {
    return (await import("./useWorkspace")) as typeof import("./useWorkspace");
  }

  it("is Personal, owner, with the groups listed after it", async () => {
    const { useWorkspace } = await load();
    const { result } = renderHook(() => useWorkspace());
    expect(result.current.workspace).toMatchObject({ id: "p_u1", type: "personal", role: "owner" });
    expect(result.current.all.map((w) => w.name)).toEqual(["Personal", "Maths class"]);
    expect(result.current.can("owner")).toBe(true);
  });

  it("switching stores the choice and reloads; roles come from the opened workspace", async () => {
    const mod = await load();
    const reload = vi.spyOn(mod.pageControl, "reload").mockImplementation(() => undefined);
    const { result } = renderHook(() => mod.useWorkspace());
    result.current.switchTo("w_class");
    expect(activeWorkspaceId()).toBe("w_class");
    expect(reload).toHaveBeenCalledTimes(1);

    vi.resetModules();
    const reopened = await load();
    const { result: after } = renderHook(() => reopened.useWorkspace());
    expect(after.current.workspace).toMatchObject({ id: "w_class", type: "group", role: "teacher" });
    expect(after.current.can("teacher")).toBe(true);
    expect(after.current.can("admin")).toBe(false);
  });

  it("shows the least privilege while the opened workspace is unknown, and goes back to Personal when it is gone", async () => {
    setActiveWorkspace("u1", "w_class");
    memberships.groups = [];
    memberships.status = "loading";
    const mod = await load();
    const reload = vi.spyOn(mod.pageControl, "reload").mockImplementation(() => undefined);
    const { result, rerender } = renderHook(() => mod.useWorkspace());
    expect(result.current.workspace).toMatchObject({ id: "w_class", role: "learner" });
    expect(result.current.loading).toBe(true);
    expect(reload).not.toHaveBeenCalled();

    memberships.status = "ready";
    rerender();
    expect(activeWorkspaceId()).toBeNull();
    expect(reload).toHaveBeenCalled();
  });

  it("a guest is always in Personal", async () => {
    setActiveWorkspace("u1", "w_class");
    auth.isGuest = true;
    const { useWorkspace } = await load();
    const { result } = renderHook(() => useWorkspace());
    expect(result.current.workspace.type).toBe("personal");
  });
});
