import { beforeEach, describe, expect, it, vi } from "vitest";

const store = new Map<string, string>();
beforeEach(() => store.clear());
vi.mock("../lib/storage", () => ({
  storage: {
    get: (k: string) => store.get(k) ?? null,
    set: (k: string, v: string) => void store.set(k, v),
    remove: (k: string) => void store.delete(k),
  },
}));

import { adoptLegacyPackId, isPackOnServer, setPackWorkspace } from "./packOrigins";

describe("pack origins", () => {
  it("remembers each (workspace, pack) pair that has a home on the server, per person", () => {
    expect(isPackOnServer("ada", "W1", "algebra-1")).toBe(false);
    setPackWorkspace("ada", "algebra-1", "W1");
    expect(isPackOnServer("ada", "W1", "algebra-1")).toBe(true);
    expect(isPackOnServer("ada", "W2", "algebra-1")).toBe(false);
    expect(isPackOnServer("bob", "W1", "algebra-1")).toBe(false);
  });

  it("the same pack id can live in two workspaces at once", () => {
    setPackWorkspace("ada", "algebra-1", "W1");
    setPackWorkspace("ada", "algebra-1", "W2");
    expect(isPackOnServer("ada", "W1", "algebra-1")).toBe(true);
    expect(isPackOnServer("ada", "W2", "algebra-1")).toBe(true);
  });

  it("still honours the entry older versions wrote under the bare pack id", () => {
    store.set("learning-os:pack-origin:ada:algebra-1", "W1");
    expect(isPackOnServer("ada", "W1", "algebra-1")).toBe(true);
    expect(isPackOnServer("ada", "W2", "algebra-1")).toBe(false);
  });
});

describe("adoptLegacyPackId", () => {
  it("scopes a bare pack id to the workspace that first held it, else the personal workspace", () => {
    store.set("learning-os:pack-origin:ada:algebra-1", "W1");
    expect(adoptLegacyPackId("ada", "algebra-1")).toBe("W1~algebra-1");
    expect(adoptLegacyPackId("ada", "local-only")).toBe("p_ada~local-only");
  });

  it("leaves a scoped key alone, so applying it twice changes nothing", () => {
    for (const id of ["algebra-1", "W1~algebra-1", "local"]) {
      const once = adoptLegacyPackId("ada", id);
      expect(adoptLegacyPackId("ada", once)).toBe(once);
    }
  });
});
