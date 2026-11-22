import { describe, expect, it } from "vitest";
import { busiestQueue, signalsForPack } from "./teacherHome";

describe("busiestQueue", () => {
  it("picks the test with the most written answers still to confirm", () => {
    expect(busiestQueue([{ testId: "a", count: 1 }, { testId: "b", count: 4 }, { testId: "c", count: 0 }])).toEqual({ testId: "b", count: 4 });
    expect(busiestQueue([{ testId: "a", count: 0 }])).toBeNull();
  });
});

const pack = {
  packId: "ratios",
  concepts: [{ id: "c", title: "Ratios" }],
  batches: [{ id: "b", name: "Morning", learners: [{ uid: "ada", name: "Ada" }] }],
  now: Date.UTC(2026, 10, 22),
};

describe("signalsForPack", () => {
  it("adds nothing when the progress read failed, and still counts a successful empty read", () => {
    expect(signalsForPack({ ...pack, progress: null })).toBeNull();
    const read = signalsForPack({ ...pack, progress: [] });
    expect(read?.weeks).toEqual([{ batchId: "b", active: 0, total: 1, level: null }]);
    expect(read?.weak).toMatchObject({ title: "Ratios", below: 1, total: 1 });
  });
});
