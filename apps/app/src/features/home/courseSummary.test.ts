import { describe, expect, it } from "vitest";
import type { Course } from "@learning-os/schema";
import { courseSummary } from "./courseSummary";

const date = () => "12 Dec";
const unit = (status: string) => ({ status }) as unknown as Course["units"][number];
const row = (statuses: string[] | null, extra: { cardsDue?: number; examAt?: number } = {}) => ({
  unitCount: statuses?.length ?? 4,
  cardsDue: extra.cardsDue ?? 0,
  examAt: extra.examAt,
  course: statuses ? ({ units: statuses.map(unit) } as unknown as Course) : undefined,
});

describe("courseSummary", () => {
  it("says Building while any unit builds or waits, and counts the ready ones", () => {
    const s = courseSummary(row(["ready", "building", "outline", "ready"], { examAt: 1 }), date);
    expect(s.kind).toBe("building");
    expect(s.status).toBe("Building");
    expect(s.meta).toBe("4 units, 2 ready, exam on 12 Dec");
    expect(s.fraction).toBe(0.5);
  });

  it("says Stopped when a unit stopped and none is building", () => {
    expect(courseSummary(row(["ready", "stopped"]), date).status).toBe("Stopped");
    expect(courseSummary(row(["failed", "outline"]), date).kind).toBe("stopped");
  });

  it("says Not built before any unit is ready, and Ready when all are", () => {
    expect(courseSummary(row(["outline", "outline"]), date)).toMatchObject({ kind: "idle", status: "Not built", fraction: 0 });
    expect(courseSummary(row(["ready", "ready"], { cardsDue: 3 }), date)).toMatchObject({ kind: "ready", status: "Ready", meta: "2 units, 3 cards due", fraction: 1 });
  });

  it("treats a course with no full record (a sample) as built, and never uses a middle dot", () => {
    const s = courseSummary(row(null), date);
    expect(s).toMatchObject({ kind: "ready", status: "Ready", fraction: 1 });
    expect(s.meta).not.toContain("·");
  });
});
