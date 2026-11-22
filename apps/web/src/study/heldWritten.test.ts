import { describe, expect, it } from "vitest";
import { clearHeldWritten, heldFromResult, readHeldWritten, rememberHeldWritten } from "./heldWritten";

function bag() {
  const memory = new Map<string, string>();
  return {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value);
    },
    removeItem: (key: string) => {
      memory.delete(key);
    },
  };
}

const item = { questionId: "q1", packId: "pack-1", conceptId: "concept-1", text: "stroke volume falls" };

describe("held written setup answers", () => {
  it("keeps an ungraded answer and drops a skip or an empty box", () => {
    expect(heldFromResult("ungraded", "  stroke volume falls  ")).toEqual({ text: "stroke volume falls" });
    expect(heldFromResult("ungraded", "  ", "job-1")).toBeNull();
    expect(heldFromResult("skip", "stroke volume falls")).toBeNull();
    expect(heldFromResult("wrong", "stroke volume falls")).toBeNull();
    expect(heldFromResult("ungraded", "kept", "job-1")).toEqual({ text: "kept", jobId: "job-1" });
  });

  it("keeps the text for one workspace, and a skip stores nothing", () => {
    const store = bag();
    rememberHeldWritten(store, "ada", "workspace-a", { ...item, jobId: "job-1" });
    expect(readHeldWritten(store, "ada", "workspace-a")).toEqual([{ ...item, jobId: "job-1" }]);
    expect(readHeldWritten(store, "ada", "workspace-b")).toEqual([]);
    clearHeldWritten(store, "ada", "workspace-a");
    expect(readHeldWritten(store, "ada", "workspace-a")).toEqual([]);
  });
});
