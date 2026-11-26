// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { db } from "@/data/db";
import { MemoryAudioStore, setAudioStore, type LessonMeta } from "@/features/audio/lib/store";
import { deleteCourse } from "./store";

const meta = (packId: string, lessonId: string): LessonMeta => ({
  workspaceId: "device",
  packId,
  lessonId,
  conceptId: "c1",
  packVersion: 1,
  mode: "narration",
  title: "A lesson",
  lines: [{ speaker: "Teacher", text: "Hello there.", startMs: 0 }],
  durationMs: 1000,
  bytes: 1,
  checksum: "a".repeat(64),
  createdAt: 1,
  localOnly: true,
});

const course = (id: string) => ({ id, title: id, tone: "device" as const, unitIndex: 1, unitCount: 2, unitTitle: "U", cardsDue: 0, weakConcepts: [], updatedAt: 1 });
const pack = (id: string, courseId: string, unitIndex: number) => ({ id, courseId, unitIndex, title: id, pack: {}, updatedAt: 1 });

describe("deleteCourse", () => {
  afterEach(() => setAudioStore(null));

  it("removes the course, its packs and the saved audio of those packs, and nothing of another course", async () => {
    const store = new MemoryAudioStore();
    setAudioStore(store);
    await db.courses.bulkPut([course("gone"), course("kept")]);
    await db.packs.bulkPut([pack("p1", "gone", 1), pack("p2", "gone", 2), pack("p3", "kept", 1)]);
    await store.put(meta("p1", "a"), new Uint8Array([1]));
    await store.put(meta("p2", "b"), new Uint8Array([2]));
    await store.put(meta("p3", "c"), new Uint8Array([3]));

    await deleteCourse("gone");

    expect(await db.courses.get("gone")).toBeUndefined();
    expect(await db.packs.where("courseId").equals("gone").count()).toBe(0);
    expect(await store.list("device", "p1")).toEqual([]);
    expect(await store.list("device", "p2")).toEqual([]);
    expect((await store.list("device", "p3")).map((m) => m.lessonId)).toEqual(["c"]);
    expect(await db.courses.get("kept")).toBeDefined();
  });

  it("still deletes the course when the audio store fails", async () => {
    setAudioStore({ ...new MemoryAudioStore(), removePack: () => Promise.reject(new Error("blocked")) } as unknown as MemoryAudioStore);
    await db.courses.put(course("c2"));
    await db.packs.put(pack("p9", "c2", 1));
    await deleteCourse("c2");
    expect(await db.courses.get("c2")).toBeUndefined();
  });
});
