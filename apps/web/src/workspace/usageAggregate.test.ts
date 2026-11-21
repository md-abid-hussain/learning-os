import { describe, expect, it } from "vitest";
import { aggregateWorkspaceUsage } from "./usageAggregate";

const names = new Map([["a", "Asha"], ["b", "Ben"]]);

describe("aggregateWorkspaceUsage", () => {
  it("adds learners' summaries across packs, by learner and by pack", () => {
    const r = aggregateWorkspaceUsage(
      [
        { uid: "a", packId: "p1", aiOnDevice: 8, aiInCloud: 2 },
        { uid: "a", packId: "p2", aiOnDevice: 1, aiInCloud: 1 },
        { uid: "b", packId: "p1", aiOnDevice: 0, aiInCloud: 4 },
        { uid: "c", packId: "p1", aiOnDevice: 0, aiInCloud: 0 },
      ],
      names,
    );
    expect(r).toMatchObject({ onDevice: 9, inCloud: 7, share: 9 / 16 });
    expect(r.learners.map((l) => [l.name, l.steps.share])).toEqual([["Asha", 0.9 * 0 + 9 / 12], ["Ben", 0]]);
    expect(r.packs.map((p) => [p.packId, p.steps.onDevice, p.steps.inCloud])).toEqual([["p1", 8, 6], ["p2", 1, 1]]);
  });

  it("names a learner who is no longer a member without exposing the uid, and has no share when nothing ran", () => {
    expect(aggregateWorkspaceUsage([{ uid: "z", packId: "p", aiOnDevice: 1, aiInCloud: 0 }], names).learners[0]?.name).toBe("Former member");
    expect(aggregateWorkspaceUsage([], names)).toMatchObject({ share: null, learners: [], packs: [] });
  });
});
