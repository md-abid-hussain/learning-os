import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/data/db";
import { saveMarks } from "@/features/tutor/lib/marks";
import { deleteCourse } from "./store";

describe("deleting a course", () => {
  beforeEach(async () => {
    await db.kv.clear();
  });
  it("removes that course's tutor marks and leaves other threads' alone", async () => {
    const marks = { messageId: "m1", items: [{ title: "T", correct: true, eventId: "e", ts: 1, conceptId: "c", packKey: "k" }] };
    await saveMarks("tutor-c1", marks);
    await saveMarks("tutor-c2", marks);
    await saveMarks("tutor-all", marks);
    await deleteCourse("c1");
    expect(await db.kv.get("tutor-marks:tutor-c1")).toBeUndefined();
    expect(await db.kv.get("tutor-marks:tutor-c2")).toBeDefined();
    expect(await db.kv.get("tutor-marks:tutor-all")).toBeDefined();
  });
});
