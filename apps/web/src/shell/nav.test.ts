import { describe, expect, it } from "vitest";
import { allowedApps, buildDock, canOpenApp, dockKind, homePath, returnPath } from "./nav";

const ids = (apps: { id: string }[]) => apps.map((app) => app.id);

describe("dock by role", () => {
  it("gives a learner the learner set, in order", () => {
    expect(ids(buildDock("learner").main)).toEqual(["today", "library", "snap", "notes", "planner", "progress"]);
    expect(buildDock("learner").admin).toEqual([]);
  });

  it("gives a teacher the teacher set", () => {
    expect(ids(buildDock("teacher").main)).toEqual(["home", "library", "builder", "batches", "assignments", "tests", "insights"]);
    expect(buildDock("teacher").admin).toEqual([]);
  });

  it("gives Owner and Admin the teacher set, then the admin set (there is no admin-only dock)", () => {
    const dock = buildDock("admin");
    expect(ids(dock.main)).toEqual(ids(buildDock("teacher").main));
    expect(ids(dock.admin)).toEqual(["members", "usage", "policy", "plan"]);
  });

  it("keeps the phone bar to four apps and More holds the rest, in dock order", () => {
    expect(ids(buildDock("learner").bar)).toEqual(["today", "library", "snap", "progress"]);
    expect(ids(buildDock("learner").more)).toEqual(["notes", "planner"]);
    expect(ids(buildDock("teacher").bar)).toEqual(["home", "library", "batches", "insights"]);
    expect(ids(buildDock("admin").bar)).toEqual(["home", "insights", "usage", "members"]);
    for (const kind of ["learner", "teacher", "admin"] as const) {
      const dock = buildDock(kind);
      expect(dock.bar).toHaveLength(4);
      expect(new Set([...ids(dock.bar), ...ids(dock.more)]).size).toBe(dock.main.length + dock.admin.length);
    }
  });

  it("uses the learner dock in a Personal workspace whatever the role", () => {
    expect(dockKind("owner", "personal")).toBe("learner");
    expect(dockKind("owner", "org")).toBe("admin");
    expect(dockKind("admin", "group")).toBe("admin");
    expect(dockKind("teacher", "org")).toBe("teacher");
    expect(dockKind("learner", "org")).toBe("learner");
  });

  it("guards routes by role", () => {
    expect(allowedApps("learner").has("members")).toBe(false);
    expect(allowedApps("teacher").has("members")).toBe(false);
    expect(allowedApps("teacher").has("today")).toBe(false);
    expect(allowedApps("admin").has("members")).toBe(true);
    expect(allowedApps("admin").has("batches")).toBe(true);
  });

  it("lets anyone open the Pack Builder in their own Personal workspace, without changing the Dock", () => {
    const personal = dockKind("owner", "personal");
    expect(personal).toBe("learner");
    expect(canOpenApp("builder", personal, "personal")).toBe(true);
    expect(ids(buildDock(personal).main)).not.toContain("builder");
    // Nothing else opens up, and a learner in someone else's workspace still has no builder.
    expect(canOpenApp("members", personal, "personal")).toBe(false);
    expect(canOpenApp("batches", personal, "personal")).toBe(false);
    expect(canOpenApp("builder", "learner", "org")).toBe(false);
    expect(canOpenApp("builder", "teacher", "org")).toBe(true);
  });

  it("returns to the page asked for only inside the workspace that was just opened", () => {
    const home = "/w/p_b/today";
    expect(returnPath("/w/p_b/library", "p_b", home)).toBe("/w/p_b/library");
    expect(returnPath("/settings/device", "p_b", home)).toBe("/settings/device");
    // A different person signed in after a sign-out: the old workspace's page would only say "No access".
    expect(returnPath("/w/p_a/today", "p_b", home)).toBe(home);
    expect(returnPath("/w/p_bb/today", "p_b", home)).toBe(home);
    expect(returnPath("//evil.example/w/p_b/", "p_b", home)).toBe(home);
    expect(returnPath(undefined, "p_b", home)).toBe(home);
    // An invite link is followed after signing in; anything that only looks like one is not.
    const link = `/join/wAbCdEfGhIjKlMnOpQrS.${"a".repeat(22)}`;
    expect(returnPath(link, "p_b", home)).toBe(link);
    expect(returnPath(`/join/x.y`, "p_b", home)).toBe(home);
    expect(returnPath(`${link}/../../settings`, "p_b", home)).toBe(home);
  });

  it("lands people on their role's first dock item", () => {
    expect(homePath({ id: "w1", role: "learner", type: "org" })).toBe("/w/w1/today");
    expect(homePath({ id: "w1", role: "teacher", type: "org" })).toBe("/w/w1/home");
    expect(homePath({ id: "p_1", role: "owner", type: "personal" })).toBe("/w/p_1/today");
  });
});
