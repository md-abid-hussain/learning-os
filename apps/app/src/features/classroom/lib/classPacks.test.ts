import type { Firestore } from "firebase/firestore";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/data/db";
import { classCourseId, ensureClassCourse, learnerRepo, listAssignable, publisherRepo, pullAssigned } from "./classPacks";

const pack = (id: string) => ({ id, title: `Pack ${id}`, concepts: [], questions: [] });
const course = (id: string) => ({ id, title: `Course ${id}`, tone: "device" as const, unitIndex: 1, unitCount: 1, unitTitle: "u", cardsDue: 0, weakConcepts: [], updatedAt: 1 });

beforeEach(async () => {
  await Promise.all([db.packs.clear(), db.courses.clear(), db.kv.clear()]);
});

describe("classroom pack movement", () => {
  it("lists only built units of the person's own courses, in unit order", async () => {
    await db.courses.bulkPut([course("c1"), course("c2")]);
    await db.packs.bulkPut([
      { id: "p2", courseId: "c1", unitIndex: 2, title: "Two", pack: pack("p2"), updatedAt: 1 },
      { id: "p1", courseId: "c1", unitIndex: 1, title: "One", pack: pack("p1"), updatedAt: 1 },
      { id: "px", courseId: classCourseId("w1"), unitIndex: 1, title: "From a class", pack: pack("px"), updatedAt: 1 },
      { id: "orphan", courseId: "gone", unitIndex: 1, title: "No course", pack: pack("orphan"), updatedAt: 1 },
    ]);
    expect((await listAssignable()).map((a) => a.packId)).toEqual(["p1", "p2"]);
  });

  it("the publisher side reads from the device and never writes back", async () => {
    await db.packs.put({ id: "p1", courseId: "c1", unitIndex: 1, title: "One", pack: pack("p1"), updatedAt: 1 });
    expect((await publisherRepo.get("w", "p1"))?.pack).toMatchObject({ id: "p1" });
    await publisherRepo.save("w", pack("p1"), { version: 3, origin: "cloud" });
    expect((await db.packs.get("p1"))?.courseId).toBe("c1");
  });

  it("the learner side saves into the class course with its version, and a course appears for the class", async () => {
    const repo = learnerRepo("w1");
    await repo.save("w1", pack("a"), { version: 2 });
    await repo.save("w1", pack("b"), { version: 1 });
    expect(await repo.get("w1", "a")).toMatchObject({ version: 2, origin: "cloud" });
    expect((await db.packs.get("b"))?.unitIndex).toBe(2);
    await ensureClassCourse("w1", "Physics");
    expect(await db.courses.get(classCourseId("w1"))).toMatchObject({ title: "Physics", unitCount: 2, tone: "cloud" });
  });

  it("pulling skips a unit the person already has, without touching the server", async () => {
    await db.packs.put({ id: "mine", courseId: "c1", unitIndex: 1, title: "Mine", pack: pack("mine"), updatedAt: 1 });
    const result = await pullAssigned({} as Firestore, "u1", "w1", "Physics", [{ id: "x", packId: "mine", version: 1, batchIds: [], dueAt: null, createdAt: null }]);
    expect(result).toEqual({ added: 0, failed: 0 });
  });
});

describe("packChecksum", () => {
  it("is the same for the same pack and changes when a question changes", async () => {
    const { packChecksum } = await import("./cloudStore");
    const base = { schemaVersion: 1, id: "p", title: "P", subjectProfile: "general", level: "x", language: "en", concepts: [], questions: [], workedExamples: [], diagrams: [] } as never;
    const a = await packChecksum(base);
    expect(await packChecksum(base)).toBe(a);
    const changed = { ...(base as object), questions: [{ id: "q1", conceptId: "c", type: "short", stem: "s", answer: "a" }] } as never;
    expect(await packChecksum(changed)).not.toBe(a);
  });
});
