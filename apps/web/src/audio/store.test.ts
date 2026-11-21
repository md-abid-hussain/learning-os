// @vitest-environment jsdom
import { IDBFactory, IDBKeyRange } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import { AudioDb, DexieAudioStore, MemoryAudioStore, type AudioStore, type LessonMeta } from "./store";
import { mergeLessons } from "./useLessons";

const meta = (over: Partial<LessonMeta> = {}): LessonMeta => ({
  workspaceId: "w1",
  packId: "p1",
  lessonId: "l1",
  conceptId: "c1",
  packVersion: 1,
  mode: "narration",
  title: "A lesson",
  lines: [{ speaker: "Teacher", text: "Hello there.", startMs: 0 }],
  durationMs: 1000,
  bytes: 3,
  checksum: "a".repeat(64),
  createdAt: 1,
  localOnly: true,
  ...over,
});

/** The same behaviour from both stores: the memory one is what tests and browsers without IndexedDB use. */
const stores: [string, () => AudioStore][] = [
  ["memory", () => new MemoryAudioStore()],
  ["IndexedDB", () => new DexieAudioStore(new AudioDb("audio-test", { indexedDB: new IDBFactory(), IDBKeyRange }))],
];

describe.each(stores)("the audio store (%s)", (_name, make) => {
  it("keeps a lesson and its audio apart from the list, newest first", async () => {
    const store = make();
    await store.put(meta({ lessonId: "old", createdAt: 1 }), new Uint8Array([1, 2, 3]));
    await store.put(meta({ lessonId: "new", createdAt: 5 }), new Uint8Array([4, 5, 6]));
    expect((await store.list("w1", "p1")).map((m) => m.lessonId)).toEqual(["new", "old"]);
    expect(await store.file("w1", "p1", "new")).toEqual(new Uint8Array([4, 5, 6]));
    expect(await store.file("w1", "p1", "nope")).toBeNull();
  });

  it("separates workspaces and packs, so one pack's lessons are never another's", async () => {
    const store = make();
    await store.put(meta(), new Uint8Array([1]));
    await store.put(meta({ workspaceId: "w2" }), new Uint8Array([2]));
    await store.put(meta({ packId: "p2" }), new Uint8Array([3]));
    expect(await store.list("w1", "p1")).toHaveLength(1);
    expect(await store.file("w2", "p1", "l1")).toEqual(new Uint8Array([2]));
  });

  it("marks a lesson as shared, removes one, and removes a whole pack", async () => {
    const store = make();
    await store.put(meta(), new Uint8Array([1]));
    await store.put(meta({ lessonId: "l2" }), new Uint8Array([2]));
    await store.put(meta({ packId: "p2" }), new Uint8Array([3]));
    await store.setLocalOnly("w1", "p1", "l1", false);
    expect((await store.list("w1", "p1")).find((m) => m.lessonId === "l1")!.localOnly).toBe(false);
    await store.remove("w1", "p1", "l2");
    expect((await store.list("w1", "p1")).map((m) => m.lessonId)).toEqual(["l1"]);
    expect(await store.file("w1", "p1", "l2")).toBeNull();
    await store.removePack("w1", "p1");
    expect(await store.list("w1", "p1")).toEqual([]);
    expect(await store.list("w1", "p2")).toHaveLength(1);
  });

  it("replaces a lesson saved twice rather than keeping two", async () => {
    const store = make();
    await store.put(meta(), new Uint8Array([1]));
    await store.put(meta({ title: "Better" }), new Uint8Array([9, 9]));
    expect(await store.list("w1", "p1")).toHaveLength(1);
    expect((await store.list("w1", "p1"))[0]!.title).toBe("Better");
    expect(await store.file("w1", "p1", "l1")).toEqual(new Uint8Array([9, 9]));
  });
});

describe("what the Listen screen lists", () => {
  it("shows a lesson only this device has as not shared, and a shared one as cached once it is downloaded", () => {
    const rows = mergeLessons([meta({ lessonId: "mine", createdAt: 3 }), meta({ lessonId: "both", createdAt: 2, localOnly: false })], [meta({ lessonId: "both", createdAt: 2, localOnly: undefined }), meta({ lessonId: "theirs", createdAt: 9 })]);
    expect(rows.map((r) => [r.meta.lessonId, r.cached, r.shared])).toEqual([
      ["theirs", false, true],
      ["mine", true, false],
      ["both", true, true],
    ]);
  });

  it("with no answer from the server, lists what is on the device and trusts a lesson's own sharing mark", () => {
    const rows = mergeLessons([meta({ lessonId: "a", localOnly: false }), meta({ lessonId: "b", createdAt: 2 })], null);
    expect(rows.find((r) => r.meta.lessonId === "a")).toMatchObject({ cached: true, shared: true });
    expect(rows.find((r) => r.meta.lessonId === "b")).toMatchObject({ cached: true, shared: false });
  });
});
