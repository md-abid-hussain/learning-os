import { beforeEach, describe, expect, it } from "vitest";

const store = new Map<string, string>();
beforeEach(() => store.clear());
import { vi } from "vitest";
vi.mock("../lib/storage", () => ({
  storage: {
    get: (k: string) => store.get(k) ?? null,
    set: (k: string, v: string) => void store.set(k, v),
    remove: (k: string) => void store.delete(k),
  },
}));

import { setPackWorkspace, workspaceOfPack } from "./packOrigins";

describe("pack origins", () => {
  it("remembers the workspace a pack came from, per person", () => {
    expect(workspaceOfPack("ada", "algebra-1")).toBeNull();
    expect(setPackWorkspace("ada", "algebra-1", "W1")).toBe(true);
    expect(workspaceOfPack("ada", "algebra-1")).toBe("W1");
    expect(workspaceOfPack("bob", "algebra-1")).toBeNull();
  });

  it("the first workspace wins: a second workspace with the same pack id cannot redirect summaries", () => {
    setPackWorkspace("ada", "algebra-1", "W1");
    expect(setPackWorkspace("ada", "algebra-1", "W2")).toBe(false);
    expect(workspaceOfPack("ada", "algebra-1")).toBe("W1");
    expect(setPackWorkspace("ada", "algebra-1", "W1")).toBe(true);
  });
});
