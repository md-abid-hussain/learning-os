import type { BuildState } from "@learning-os/pack-builder";

/** A saved Pack Builder checkpoint with `ready` of `total` sections written and the sections step running (tests only). */
export function savedBuild(buildId: string, ready: number, total: number, over: Partial<BuildState> = {}): BuildState {
  const ids = Array.from({ length: total }, (_, i) => `c${i + 1}`);
  const step = (status: BuildState["steps"]["outline"]["status"]) => ({ status });
  return {
    version: 1,
    buildId,
    createdAt: 1,
    updatedAt: 2,
    elapsedMs: 0,
    status: "running",
    options: { title: "Unit", steps: { diagrams: true, verify: false }, profile: { diagrams: "svg", verifyNumeric: false } } as unknown as BuildState["options"],
    sources: [],
    units: [],
    batches: [],
    steps: { ingest: step("done"), outline: step("done"), sections: step("running"), diagrams: step("pending"), verify: step("skipped"), assemble: step("pending") },
    outlineBatches: {},
    outline: ids.map((id) => ({ id, title: id, summary: id, prerequisiteIds: [], sourceRefs: [], unitIds: [] })),
    sections: Object.fromEntries(ids.map((id, i) => [id, { conceptId: id, status: i < ready ? "done" : "pending", attempts: i < ready ? 1 : 0 }])),
    diagrams: {},
    verification: {},
    flags: [],
    usageByModel: {},
    usageByStep: {},
    ...over,
  };
}
