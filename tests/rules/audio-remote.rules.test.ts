import { describe, expect, it } from "vitest";
import { sha256HexOf } from "@learning-os/schema";
import { AudioRemoteError, deleteRemoteLesson, downloadLesson, listRemoteLessons, publishLesson } from "../../apps/web/src/audio/remote";
import type { LessonMeta } from "../../apps/web/src/audio/store";
import { W, dbFor, useRulesEnvironment } from "./harness";

/** The audio lesson store against the Firestore emulator and the real rules: staff publish, learners list and download. */
useRulesEnvironment("demo-learning-os-audio-remote");

const staff = () => ({ db: dbFor("teacher"), uid: "tessa" });
const learner = () => ({ db: dbFor("learner"), uid: "lena" });
const outsider = () => ({ db: dbFor("other"), uid: "otto" });

async function lesson(size: number, over: Partial<LessonMeta> = {}): Promise<{ meta: LessonMeta; file: Uint8Array }> {
  const file = new Uint8Array(size).map((_, i) => (i * 7 + 3) % 251);
  const meta: LessonMeta = {
    workspaceId: W,
    packId: "pubpack",
    lessonId: "l1",
    conceptId: "c1",
    packVersion: 1,
    mode: "discussion",
    title: "Linear equations: a two-teacher discussion",
    lines: [
      { speaker: "Teacher A", text: "Hello.", startMs: 0 },
      { speaker: "Teacher B", text: "Hi.", startMs: 1500 },
    ],
    durationMs: 3000,
    bytes: file.length,
    checksum: await sha256HexOf(file),
    createdAt: 0,
    ...over,
  };
  return { meta, file };
}

describe("audio lessons on the server", () => {
  it("a teacher publishes a multi-chunk lesson and a learner lists and downloads it, checksum and all", async () => {
    const { meta, file } = await lesson(1_900_000); // three chunks
    await publishLesson(staff(), meta, file);
    const listed = await listRemoteLessons(learner(), W, "pubpack");
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ lessonId: "l1", mode: "discussion", conceptId: "c1", bytes: file.length, checksum: meta.checksum });
    expect(listed[0]!.createdAt).toBeGreaterThan(0);
    expect(listed[0]!.lines).toEqual(meta.lines);
    const progress: number[] = [];
    const got = await downloadLesson(learner(), listed[0]!, (f) => progress.push(f));
    expect(got).toEqual(file);
    expect(progress.at(-1)).toBe(1);
  });

  it("a learner cannot publish or remove a lesson, and an outsider cannot list or download one", async () => {
    const { meta, file } = await lesson(5000);
    await expect(publishLesson(learner(), meta, file)).rejects.toMatchObject({ code: "denied" });
    await publishLesson(staff(), meta, file);
    await expect(deleteRemoteLesson(learner(), W, "pubpack", "l1")).rejects.toMatchObject({ code: "denied" });
    await expect(listRemoteLessons(outsider(), W, "pubpack")).rejects.toBeInstanceOf(AudioRemoteError);
    await expect(downloadLesson(outsider(), meta)).rejects.toBeInstanceOf(AudioRemoteError);
  });

  it("refuses audio that does not match its description before anything is sent", async () => {
    const { meta, file } = await lesson(5000);
    await expect(publishLesson(staff(), { ...meta, checksum: "b".repeat(64) }, file)).rejects.toMatchObject({ code: "corrupt" });
    await expect(publishLesson(staff(), { ...meta, bytes: 1 }, file)).rejects.toMatchObject({ code: "corrupt" });
    expect(await listRemoteLessons(staff(), W, "pubpack")).toEqual([]);
  });

  it("will not publish a lesson for a pack that is not on the server", async () => {
    const { meta, file } = await lesson(5000, { packId: "nopack" });
    await expect(publishLesson(staff(), meta, file)).rejects.toMatchObject({ code: "denied" });
  });

  it("finds audio that was changed on the server (a chunk with a wrong checksum) when it is downloaded", async () => {
    const { meta, file } = await lesson(900_000);
    await publishLesson(staff(), meta, file);
    await expect(downloadLesson(learner(), { ...meta, checksum: "c".repeat(64) })).rejects.toMatchObject({ code: "corrupt" });
  });

  it("removes a lesson and all its chunks together", async () => {
    const { meta, file } = await lesson(900_000);
    await publishLesson(staff(), meta, file);
    await deleteRemoteLesson(staff(), W, "pubpack", "l1");
    expect(await listRemoteLessons(learner(), W, "pubpack")).toEqual([]);
    await expect(downloadLesson(learner(), meta)).rejects.toMatchObject({ code: "missing" });
    // The same id can be used again.
    await publishLesson(staff(), meta, file);
    expect(await listRemoteLessons(learner(), W, "pubpack")).toHaveLength(1);
  });
});
