import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { storage } from "@/lib/storage";
import { readRestSundays, writeRestSundays } from "./rest";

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

describe("readRestSundays", () => {
  it("keeps two workspaces apart and ignores an old account-wide flag", () => {
    storage.set("learning-os:rest-sundays:ada", "1");
    writeRestSundays("ada", "workspace-a", true);
    expect(readRestSundays("ada", "workspace-a")).toBe(true);
    expect(readRestSundays("ada", "workspace-b")).toBe(false);
    expect(storage.get("learning-os:rest-sundays:ada:workspace-a")).toBe("1");
    expect(storage.get("learning-os:rest-sundays:ada:workspace-b")).toBeNull();
  });
});
