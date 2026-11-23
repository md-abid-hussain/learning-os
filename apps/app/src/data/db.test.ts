import { describe, expect, it } from "vitest";
import { getKv, LearningOsDB, setKv } from "./db";

describe("device database skeleton", () => {
  it("stores and reads key/value rows, with a fallback for missing keys", async () => {
    const database = new LearningOsDB("test-db-1");
    expect(await getKv("missing", 7, database)).toBe(7);
    await setKv("seeded", { done: true }, database);
    expect(await getKv("seeded", null, database)).toEqual({ done: true });
    await database.delete();
  });

  it("overwrites a key", async () => {
    const database = new LearningOsDB("test-db-2");
    await setKv("k", 1, database);
    await setKv("k", 2, database);
    expect(await getKv("k", 0, database)).toBe(2);
    expect(await database.kv.count()).toBe(1);
    await database.delete();
  });
});
