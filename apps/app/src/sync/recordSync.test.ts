import { MemoryAudioStore, audioStoreFor, setAudioStore, type LessonMeta } from "@/features/audio/lib/store";
import { RECORD_BODY_MAX, recordKey, type Passage } from "@learning-os/schema";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LearningOsDB, type CourseRow } from "@/data/db";
import { editNote, removeNote, saveNote } from "@/data/notes";
import { readSearchEntry, saveSearchEntry } from "@/data/searchEntry";
import { chunkSpan, collectLocal, isLegacyChunk, PASSAGES_PER_CHUNK, syncRecords, type RecordRemote, type RemoteRecord } from "./recordSync";
import linear from "../../../../samples/packs/linear-equations-argon.pack.json";

/** An in-memory stand-in for `users/{uid}/records` that applies the rules' clock check, with a server clock that ticks once per write. */
function fakeServer() {
  const docs = new Map<string, RemoteRecord>();
  let tick = 1_000;
  const down = { value: false };
  const remote: RecordRemote = {
    async pull(since) {
      if (down.value) throw new Error("offline");
      return [...docs.values()].filter((d) => d.updatedAtMs >= since).sort((a, b) => a.updatedAtMs - b.updatedAtMs);
    },
    async push(r) {
      if (down.value) throw Object.assign(new Error("offline"), { code: "unavailable" });
      const prior = docs.get(r.key);
      if (prior && r.rev < prior.rev) throw Object.assign(new Error("stale"), { code: "permission-denied" });
      docs.set(r.key, { ...r, updatedAtMs: ++tick });
    },
  };
  return { docs, remote, down };
}

const course = (id: string, over: Partial<CourseRow> = {}): CourseRow => ({ id, title: `Course ${id}`, tone: "cloud", unitIndex: 1, unitCount: 1, unitTitle: "Unit", cardsDue: 0, weakConcepts: [], updatedAt: 1, ...over });
const passage = (sourceId: string, ord: number): Passage => ({ id: `${sourceId}-p${ord}`, sourceId, ord, text: `Passage ${ord} of ${sourceId}`, tokens: 5 });

let names: string[] = [];
const open = (tag: string) => {
  const name = `rec-${tag}-${Math.random().toString(36).slice(2)}`;
  names.push(name);
  return new LearningOsDB(name);
};
afterEach(async () => {
  await Promise.all(names.map((n) => new LearningOsDB(n).delete()));
  names = [];
});

let clock = 10_000;
const opts = () => ({ now: () => (clock += 10) });

describe("records sync", () => {
  let a: LearningOsDB;
  let b: LearningOsDB;
  beforeEach(() => {
    a = open("a");
    b = open("b");
  });

  it("uploads a device's work and a second device receives it", async () => {
    const { docs, remote } = fakeServer();
    await a.courses.put(course("c1"));
    await a.sources.put({ id: "s1", kind: "note", title: "Notes", keyTerms: [], passageCount: 2, status: "ready", createdAt: 1 });
    await a.passages.bulkPut([passage("s1", 0), passage("s1", 1)]);
    await a.threads.put({ id: "t1", courseId: "c1", mode: "guide", scope: { course: true, sourceIds: [], web: false }, summary: "", messageCount: 1, updatedAt: 1 });
    await a.messages.put({ id: "m1", threadId: "t1", role: "user", text: "hi", blocks: [], citations: [], createdAt: 1 });

    const up = await syncRecords(a, "u1", remote, opts());
    expect(up).toMatchObject({ pushed: 5, failed: 0 });
    expect([...docs.keys()].sort()).toEqual(["chunk~s1~0", "course~c1", "message~t1~m1", "source~s1", "thread~t1"]);

    const down = await syncRecords(b, "u1", remote, opts());
    expect(down.pulled).toBe(5);
    expect((await b.courses.get("c1"))?.title).toBe("Course c1");
    expect((await b.passages.toArray()).map((p) => p.ord).sort()).toEqual([0, 1]);
    expect((await b.messages.get("m1"))?.threadId).toBe("t1");
    // Nothing changed: the next round sends and applies nothing.
    expect(await syncRecords(b, "u1", remote, opts())).toMatchObject({ pulled: 0, pushed: 0 });
    expect(await syncRecords(a, "u1", remote, opts())).toMatchObject({ pulled: 0, pushed: 0 });
  });

  it("carries a personal note to the person's other device, an edit, and its removal; a bad note is skipped", async () => {
    const { docs, remote } = fakeServer();
    const note = await saveNote({ source: "highlight", text: "", quote: "stroke volume", packId: "pk1", conceptId: "c-1", conceptTitle: "Stroke volume" }, a, 5);
    await syncRecords(a, "u1", remote, opts());
    expect(docs.has(`note~${note.id}`)).toBe(true);
    await syncRecords(b, "u1", remote, opts());
    expect(await b.notes.get(note.id)).toEqual(note);
    expect(await syncRecords(b, "u1", remote, opts())).toMatchObject({ pulled: 0, pushed: 0 });

    await editNote(note.id, "Jug analogy: $V = EDV - ESV$", b);
    await syncRecords(b, "u1", remote, opts());
    await syncRecords(a, "u1", remote, opts());
    expect((await a.notes.get(note.id))?.text).toBe("Jug analogy: $V = EDV - ESV$");

    await removeNote(note.id, a);
    await syncRecords(a, "u1", remote, opts());
    await syncRecords(b, "u1", remote, opts());
    expect(await b.notes.get(note.id)).toBeUndefined();

    await remote.push({ key: "note~bad", kind: "note", ref: "bad", body: JSON.stringify({ id: "bad", source: "shared-with-teacher", text: "x", createdAt: 1, updatedAt: 1 }), rev: 1 });
    expect((await syncRecords(b, "u1", remote, opts())).skipped).toBe(1);
    expect(await b.notes.get("bad")).toBeUndefined();
  });

  it("carries Google's Search suggestions of a source and of a message, and settles (no upload loop between devices)", async () => {
    const { docs, remote } = fakeServer();
    const html = '<div class="chip"><a href="https://www.google.com/search?q=b-trees">b-trees</a></div>';
    await a.sources.put({ id: "s1", kind: "search", title: "b-trees", keyTerms: [], passageCount: 0, status: "ready", createdAt: 1 });
    await a.threads.put({ id: "t1", courseId: null, mode: "guide", scope: { course: true, sourceIds: [], web: true }, summary: "", messageCount: 1, updatedAt: 1 });
    await a.messages.put({ id: "m1", threadId: "t1", role: "tutor", text: "answer", blocks: [], citations: [], createdAt: 1 });
    await saveSearchEntry("s1", html, a);
    await saveSearchEntry("m1", html, a);
    await syncRecords(a, "u1", remote, opts());
    expect(JSON.parse(docs.get("source~s1")!.body).searchEntry).toBe(html);
    expect(JSON.parse(docs.get("message~t1~m1")!.body).searchEntry).toBe(html);

    await syncRecords(b, "u1", remote, opts());
    expect(await readSearchEntry("s1", b)).toBe(html);
    expect(await readSearchEntry("m1", b)).toBe(html);
    // The row on this device does not carry it; it is kept where the screens read it.
    expect(await b.sources.get("s1")).not.toHaveProperty("searchEntry");
    expect(await b.messages.get("m1")).not.toHaveProperty("searchEntry");
    // Settled on both devices: another round moves nothing.
    expect(await syncRecords(b, "u1", remote, opts())).toMatchObject({ pulled: 0, pushed: 0 });
    expect(await syncRecords(a, "u1", remote, opts())).toMatchObject({ pulled: 0, pushed: 0 });
    // Removing the source removes its markup on the other device too.
    await a.sources.delete("s1");
    await syncRecords(a, "u1", remote, opts());
    await syncRecords(b, "u1", remote, opts());
    expect(await readSearchEntry("s1", b)).toBeUndefined();
  });

  it("leaves a markup that does not fit the record out, and the record still syncs", async () => {
    const { docs, remote } = fakeServer();
    await a.sources.put({ id: "s1", kind: "search", title: "x", keyTerms: [], passageCount: 0, status: "ready", createdAt: 1 });
    await saveSearchEntry("s1", "x".repeat(9000), a);
    await syncRecords(a, "u1", remote, opts());
    expect(JSON.parse(docs.get("source~s1")!.body)).not.toHaveProperty("searchEntry");
  });

  it("carries a unit pack, and keeps a source's passages in chunks of the limit", async () => {
    const { docs, remote } = fakeServer();
    await a.packs.put({ id: "pk1", courseId: "c1", unitIndex: 1, title: "Linear equations", pack: linear, updatedAt: 1 });
    await a.passages.bulkPut(Array.from({ length: PASSAGES_PER_CHUNK + 5 }, (_, i) => passage("s1", i)));
    await syncRecords(a, "u1", remote, opts());
    expect([...docs.keys()].sort()).toEqual(["chunk~s1~0", "chunk~s1~1", "pack~pk1"]);
    expect(docs.get("chunk~s1~0")!.body.length).toBeLessThan(RECORD_BODY_MAX.chunk);
    await syncRecords(b, "u1", remote, opts());
    expect(await b.passages.count()).toBe(PASSAGES_PER_CHUNK + 5);
    expect((await b.packs.get("pk1"))?.title).toBe("Linear equations");
  });

  it("the later upload wins when both devices changed a record, and both end up the same", async () => {
    const { remote } = fakeServer();
    await a.courses.put(course("c1"));
    await syncRecords(a, "u1", remote, opts());
    await syncRecords(b, "u1", remote, opts());
    await a.courses.update("c1", { title: "From A" });
    await b.courses.update("c1", { title: "From B" });
    await syncRecords(a, "u1", remote, opts());
    await syncRecords(b, "u1", remote, opts()); // B uploads after A: B's edit is the later write
    await syncRecords(a, "u1", remote, opts());
    expect((await a.courses.get("c1"))?.title).toBe("From B");
    expect((await b.courses.get("c1"))?.title).toBe("From B");
  });

  it("a deletion reaches the other device; an edit there to a record deleted here is not silently lost", async () => {
    const { docs, remote } = fakeServer();
    await a.courses.bulkPut([course("c1"), course("c2")]);
    await syncRecords(a, "u1", remote, opts());
    await syncRecords(b, "u1", remote, opts());
    await a.courses.delete("c1");
    await syncRecords(a, "u1", remote, opts());
    expect(docs.get("course~c1")).toMatchObject({ deleted: true, body: "" });
    await syncRecords(b, "u1", remote, opts());
    expect(await b.courses.get("c1")).toBeUndefined();
    expect(await b.courses.get("c2")).toBeDefined();
  });

  it("a synced pack deletion clears the saved audio in the database the pack lived in, not the open workspace's", async () => {
    const { remote } = fakeServer();
    const openStore = new MemoryAudioStore();
    setAudioStore(openStore);
    const lesson = (id: string): LessonMeta => ({ workspaceId: "device", packId: "pk1", lessonId: id, conceptId: "c1", packVersion: 1, mode: "narration", title: "L", lines: [], durationMs: 1, bytes: 1, checksum: "a".repeat(64), createdAt: 1, localOnly: true });
    const ownStore = audioStoreFor(b.name);
    try {
      await a.packs.put({ id: "pk1", courseId: "c1", unitIndex: 1, title: "Linear equations", pack: linear, updatedAt: 1 });
      await syncRecords(a, "u1", remote, opts());
      await syncRecords(b, "u1", remote, opts());
      await ownStore.put(lesson("in-b"), new Uint8Array([1]));
      await openStore.put(lesson("in-open"), new Uint8Array([2]));
      await a.packs.delete("pk1");
      await syncRecords(a, "u1", remote, opts());
      await syncRecords(b, "u1", remote, opts());
      expect(await b.packs.get("pk1")).toBeUndefined();
      expect(await ownStore.list("device", "pk1")).toEqual([]);
      expect((await openStore.list("device", "pk1")).map((m) => m.lessonId)).toEqual(["in-open"]);
    } finally {
      setAudioStore(null);
    }
  });

  it("removing passages removes their chunk on the other device", async () => {
    const { remote } = fakeServer();
    await a.passages.bulkPut(Array.from({ length: PASSAGES_PER_CHUNK + 1 }, (_, i) => passage("s1", i)));
    await syncRecords(a, "u1", remote, opts());
    await syncRecords(b, "u1", remote, opts());
    await a.passages.bulkDelete([`s1-p${PASSAGES_PER_CHUNK}`]);
    await syncRecords(a, "u1", remote, opts());
    await syncRecords(b, "u1", remote, opts());
    expect(await b.passages.count()).toBe(PASSAGES_PER_CHUNK);
  });

  it("leaves a record that does not validate alone, and never stores it", async () => {
    const { docs, remote } = fakeServer();
    docs.set("course~bad", { key: "course~bad", kind: "course", ref: "bad", body: JSON.stringify({ id: "bad", title: 5 }), rev: 5, updatedAtMs: 2000 });
    docs.set("course~mismatch", { key: "course~mismatch", kind: "course", ref: "mismatch", body: JSON.stringify(course("other")), rev: 5, updatedAtMs: 2001 });
    docs.set("course~garbage", { key: "course~garbage", kind: "course", ref: "garbage", body: "not json", rev: 5, updatedAtMs: 2002 });
    const r = await syncRecords(a, "u1", remote, opts());
    expect(r).toMatchObject({ pulled: 0, skipped: 3, failed: 0 });
    expect(await a.courses.count()).toBe(0);
  });

  it("does not upload what the caller skips (the bundled samples)", async () => {
    const { docs, remote } = fakeServer();
    await a.courses.bulkPut([course("sample"), course("mine")]);
    await syncRecords(a, "u1", remote, { ...opts(), skip: (_kind, ref) => ref === "sample" });
    expect([...docs.keys()]).toEqual(["course~mine"]);
    expect((await collectLocal(a)).has(recordKey("course", "sample"))).toBe(true);
  });

  it("another person's memory of the server is not reused", async () => {
    const { docs, remote } = fakeServer();
    await a.courses.put(course("c1"));
    await syncRecords(a, "u1", remote, opts());
    docs.clear();
    // Signed in as someone else on the same database: everything here is new to that account and is uploaded.
    const r = await syncRecords(a, "u2", remote, opts());
    expect(r.pushed).toBe(1);
    expect(docs.has("course~c1")).toBe(true);
  });

  it("when the server is unreachable nothing is lost, the round reports it, and the next round catches up", async () => {
    const { docs, remote, down } = fakeServer();
    await a.courses.bulkPut(["c1", "c2", "c3", "c4", "c5"].map((id) => course(id)));
    down.value = true;
    await expect(syncRecords(a, "u1", remote, opts())).rejects.toThrow("offline"); // the pull fails first: nothing is marked as sent
    down.value = false;
    const r = await syncRecords(a, "u1", remote, opts());
    expect(r).toMatchObject({ pushed: 5, failed: 0 });
    expect(docs.size).toBe(5);
  });

  it("stops after three refusals in a row and tries the rest next round", async () => {
    const { docs, remote } = fakeServer();
    await a.courses.bulkPut(["c1", "c2", "c3", "c4", "c5"].map((id) => course(id)));
    let refuse = true;
    const flaky: RecordRemote = { pull: remote.pull, push: (r) => (refuse ? Promise.reject(Object.assign(new Error("no"), { code: "permission-denied" })) : remote.push(r)) };
    const r = await syncRecords(a, "u1", flaky, opts());
    expect(r).toMatchObject({ pushed: 0, failed: 3 });
    expect(r.error).toBeDefined();
    refuse = false;
    expect(await syncRecords(a, "u1", flaky, opts())).toMatchObject({ pushed: 5, failed: 0 });
    expect(docs.size).toBe(5);
  });

  it("an edit made while the pull is in flight is kept and uploaded, not overwritten", async () => {
    const { remote } = fakeServer();
    await a.courses.put(course("c1"));
    await syncRecords(a, "u1", remote, opts());
    await syncRecords(b, "u1", remote, opts());
    await a.courses.update("c1", { title: "Edited on A" });
    await syncRecords(a, "u1", remote, opts()); // the server now has "Edited on A"
    const racing: RecordRemote = {
      push: remote.push,
      pull: async (since) => {
        const got = await remote.pull(since);
        await b.courses.update("c1", { title: "Typed on B meanwhile" }); // the learner types during the network wait
        return got;
      },
    };
    await syncRecords(b, "u1", racing, opts());
    expect((await b.courses.get("c1"))?.title).toBe("Typed on B meanwhile");
    await syncRecords(a, "u1", remote, opts());
    expect((await a.courses.get("c1"))?.title).toBe("Typed on B meanwhile");
  });

  it("a source still being read stays on the device until it is ready", async () => {
    const { docs, remote } = fakeServer();
    await a.sources.put({ id: "s1", kind: "note", title: "Notes", keyTerms: [], passageCount: 0, status: "pending", createdAt: 1 });
    await syncRecords(a, "u1", remote, opts());
    expect(docs.size).toBe(0);
    await a.sources.update("s1", { status: "ready" });
    await syncRecords(a, "u1", remote, opts());
    expect(docs.has("source~s1")).toBe(true);
  });

  it("property: two devices that sync until quiet end with the same courses", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.record({ device: fc.boolean(), op: fc.constantFrom("put", "del", "sync"), id: fc.constantFrom("c1", "c2", "c3"), title: fc.string({ minLength: 1, maxLength: 8 }) }), { maxLength: 14 }),
        async (steps) => {
          const server = fakeServer();
          const x = open("px");
          const y = open("py");
          try {
            for (const s of steps) {
              const d = s.device ? x : y;
              if (s.op === "put") await d.courses.put(course(s.id, { title: s.title }));
              else if (s.op === "del") await d.courses.delete(s.id);
              else await syncRecords(d, "u1", server.remote, opts());
            }
            for (let i = 0; i < 3; i++) {
              await syncRecords(x, "u1", server.remote, opts());
              await syncRecords(y, "u1", server.remote, opts());
            }
            const view = async (d: LearningOsDB) => (await d.courses.toArray()).map((c) => `${c.id}:${c.title}`).sort();
            expect(await view(x)).toEqual(await view(y));
          } finally {
            await x.delete();
            await y.delete();
          }
        },
      ),
      { numRuns: 25 },
    );
  });

  it("property: two devices writing the same record in the same millisecond with different bodies converge", async () => {
    await fc.assert(
      fc.asyncProperty(fc.string({ minLength: 1, maxLength: 8 }), fc.string({ minLength: 1, maxLength: 8 }), fc.boolean(), async (t1, t2, xFirst) => {
        const server = fakeServer();
        const x = open("tx");
        const y = open("ty");
        // Both clocks read the same millisecond, so both uploads carry the same rev.
        const same = { now: () => 50_000 };
        try {
          await x.courses.put(course("c1", { title: t1 }));
          await y.courses.put(course("c1", { title: t2 }));
          const [first, second] = xFirst ? [x, y] : [y, x];
          await syncRecords(first, "u1", server.remote, same);
          await syncRecords(second, "u1", server.remote, same);
          for (let i = 0; i < 3; i++) {
            await syncRecords(x, "u1", server.remote, opts());
            await syncRecords(y, "u1", server.remote, opts());
          }
          expect((await x.courses.get("c1"))?.title).toBe((await y.courses.get("c1"))?.title);
        } finally {
          await x.delete();
          await y.delete();
        }
      }),
      { numRuns: 20 },
    );
  });

  it("property: passages with gaps in their order reach the other device exactly, and a re-ingest (ords 0..m-1, which is how a source's passages are replaced) keeps them exact", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.uniqueArray(fc.integer({ min: 0, max: 200 }), { minLength: 1, maxLength: 90 }),
        fc.integer({ min: 0, max: 120 }),
        async (ords, m) => {
          const server = fakeServer();
          const x = open("gx");
          const y = open("gy");
          try {
            await x.sources.put({ id: "s1", kind: "note", title: "S", keyTerms: [], passageCount: ords.length, status: "ready", createdAt: 1 });
            await x.passages.bulkPut(ords.map((o) => passage("s1", o)));
            await syncRecords(x, "u1", server.remote, opts());
            await syncRecords(y, "u1", server.remote, opts());
            const view = async (d: LearningOsDB) => (await d.passages.where("sourceId").equals("s1").toArray()).map((p) => p.ord).sort((a, b) => a - b);
            expect(await view(y)).toEqual(await view(x));
            // Re-ingest: every passage of the source is replaced by a fresh, gap-free 0..m-1 (library ingest does exactly this).
            await x.passages.where("sourceId").equals("s1").delete();
            await x.passages.bulkPut(Array.from({ length: m }, (_, i) => passage("s1", i)));
            await syncRecords(x, "u1", server.remote, opts());
            await syncRecords(y, "u1", server.remote, opts());
            expect(await view(y)).toEqual(await view(x));
          } finally {
            await x.delete();
            await y.delete();
          }
        },
      ),
      { numRuns: 25 },
    );
  });

  it("a chunk cut by an older version (by position) never replaces passages beyond its own span", () => {
    // Old cut: ords 50..89 as chunk 1. New buckets own whole spans; old ones only what they cover.
    const old = Array.from({ length: 40 }, (_, i) => ({ ord: 50 + i }));
    expect(chunkSpan(1, old)).toEqual([50, 90]);
    expect(chunkSpan(1, Array.from({ length: 10 }, (_, i) => ({ ord: 40 + i * 3 })))).toEqual([40, 80]);
    // An old chunk that sits inside one bucket after a previous one reached into it: never below its own first passage.
    expect(chunkSpan(1, Array.from({ length: 20 }, (_, i) => ({ ord: 50 + i })))).toEqual([50, 80]);
    expect(isLegacyChunk(0, [{ ord: 0 }, { ord: 45 }])).toBe(true);
    expect(isLegacyChunk(1, [{ ord: 50 }])).toBe(false);
  });

  it("never overwrites a record a newer version of the app wrote that this one cannot read, and says it held the edit", async () => {
    const { docs, remote } = fakeServer();
    await a.courses.put(course("c1", { title: "Mine" }));
    await syncRecords(a, "u1", remote, opts());
    // A newer app version writes a shape this one cannot read, with a newer clock.
    const newer = { ...JSON.parse(docs.get("course~c1")!.body), title: 42, futureField: true };
    await remote.push({ key: "course~c1", kind: "course", ref: "c1", body: JSON.stringify(newer), rev: (docs.get("course~c1")!.rev) + 100 });
    const before = docs.get("course~c1")!.body;
    // Pulled and left alone; then the learner edits the course here.
    expect((await syncRecords(a, "u1", remote, opts())).skipped).toBe(1);
    await a.courses.put(course("c1", { title: "Edited here" }));
    const round = await syncRecords(a, "u1", remote, opts());
    expect(round).toMatchObject({ pushed: 0, held: 1 });
    expect(docs.get("course~c1")!.body).toBe(before);
    // Deleting it here does not delete the server's newer version either.
    await a.courses.delete("c1");
    await syncRecords(a, "u1", remote, opts());
    expect(docs.get("course~c1")!.deleted).toBeFalsy();
    // Once the server holds a version this app can read again (here: written by a device that reads it), sync carries on.
    await remote.push({ key: "course~c1", kind: "course", ref: "c1", body: JSON.stringify(course("c1", { title: "Readable" })), rev: docs.get("course~c1")!.rev + 1 });
    const readable = await syncRecords(a, "u1", remote, opts());
    expect((await a.courses.get("c1"))?.title).toBe("Readable");
    // The edit made here while it was held was never sent, and the person is told it was replaced.
    expect(readable.heldReplaced).toEqual([{ kind: "course", ref: "c1" }]);
  });

  it("moving from old position-cut chunks loses no passages (old chunk0 = 0..29 and 40..49, old chunk1 = 50..69)", async () => {
    const { docs, remote } = fakeServer();
    const ords = [...Array.from({ length: 30 }, (_, i) => i), ...Array.from({ length: 30 }, (_, i) => 40 + i)];
    const rows = ords.map((o) => passage("s1", o));
    // What an older app uploaded for this source: chunks cut by position, 40 at a time.
    await remote.push({ key: "source~s1", kind: "source", ref: "s1", body: JSON.stringify({ id: "s1", kind: "note", title: "S", keyTerms: [], passageCount: ords.length, status: "ready", createdAt: 1 }), rev: 1 });
    await remote.push({ key: "chunk~s1~0", kind: "chunk", ref: "0", parent: "s1", body: JSON.stringify(rows.slice(0, 40)), rev: 2 });
    await remote.push({ key: "chunk~s1~1", kind: "chunk", ref: "1", parent: "s1", body: JSON.stringify(rows.slice(40)), rev: 3 });
    await syncRecords(a, "u1", remote, opts());
    expect((await a.passages.where("sourceId").equals("s1").toArray()).map((p) => p.ord).sort((x, y) => x - y)).toEqual(ords);
    // And after this device re-cuts and uploads, another device gets all of them too.
    await syncRecords(b, "u1", remote, opts());
    expect((await b.passages.where("sourceId").equals("s1").toArray()).map((p) => p.ord).sort((x, y) => x - y)).toEqual(ords);
    expect(docs.get("chunk~s1~0")?.deleted).toBeFalsy();
  });

  it("never sends a deletion marker for a chunk key last seen in the old form", async () => {
    const { docs, remote } = fakeServer();
    const rows = [80, 81, 82].map((o) => passage("s1", o));
    await remote.push({ key: "source~s1", kind: "source", ref: "s1", body: JSON.stringify({ id: "s1", kind: "note", title: "S", keyTerms: [], passageCount: 3, status: "ready", createdAt: 1 }), rev: 1 });
    // An old chunk numbered 1 holding ords 80..82 (bucket 2 in the new form).
    await remote.push({ key: "chunk~s1~1", kind: "chunk", ref: "1", parent: "s1", body: JSON.stringify(rows), rev: 2 });
    await syncRecords(a, "u1", remote, opts());
    await syncRecords(a, "u1", remote, opts());
    expect(docs.get("chunk~s1~1")?.deleted).toBeFalsy();
    expect(docs.has("chunk~s1~2")).toBe(true);
  });

  it("reports a change from another device that an edit here replaced, and work too large to sync", async () => {
    const { remote } = fakeServer();
    await a.courses.put(course("c1", { title: "First" }));
    await syncRecords(a, "u1", remote, opts());
    await syncRecords(b, "u1", remote, opts());
    await b.courses.put(course("c1", { title: "Edited on b" }));
    await syncRecords(b, "u1", remote, opts());
    await a.courses.put(course("c1", { title: "Edited on a" }));
    const round = await syncRecords(a, "u1", remote, opts());
    expect(round.replaced).toEqual([{ kind: "course", ref: "c1" }]);
    await a.courses.put(course("huge", { title: "x", unitTitle: "u".repeat(RECORD_BODY_MAX.course) }));
    expect((await syncRecords(a, "u1", remote, opts())).tooLarge).toEqual([{ kind: "course", ref: "huge" }]);
  });
});
