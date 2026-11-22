import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { storage } from "@/lib/storage";
import { readGoal, writeGoal } from "./goal";

const memory = new Map<string, string>();

afterEach(() => {
  vi.unstubAllGlobals();
});

beforeEach(() => {
  memory.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, String(value));
    },
    removeItem: (key: string) => {
      memory.delete(key);
    },
    clear: () => {
      memory.clear();
    },
  });
});

describe("readGoal", () => {
  it("keeps two workspaces on the same account apart", () => {
    writeGoal("ada", { label: "Algebra", minutes: 20 }, "workspace-a");
    writeGoal("ada", { label: "Biology", minutes: 30 }, "workspace-b");
    expect(readGoal("ada", "workspace-a")).toMatchObject({ label: "Algebra", minutes: 20 });
    expect(readGoal("ada", "workspace-b")).toMatchObject({ label: "Biology", minutes: 30 });
    expect(storage.get("learning-os:goal:ada:workspace-a")).toContain("Algebra");
    expect(storage.get("learning-os:goal:ada:workspace-b")).toContain("Biology");
    expect(storage.get("learning-os:goal:ada")).toBeNull();
  });

  it("still reads and writes the account goal, and a workspace with no goal of its own uses that", () => {
    writeGoal("ada", { label: "Exam", minutes: 15 });
    expect(readGoal("ada")).toMatchObject({ label: "Exam", minutes: 15 });
    expect(storage.get("learning-os:goal:ada")).toContain("Exam");
    expect(readGoal("ada", "workspace-a")).toMatchObject({ label: "Exam", minutes: 15 });
    writeGoal("ada", { label: "Algebra", minutes: 20 }, "workspace-a");
    expect(readGoal("ada", "workspace-a").label).toBe("Algebra");
    expect(readGoal("ada").label).toBe("Exam");
  });
});
