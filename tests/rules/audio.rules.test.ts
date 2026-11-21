import { describe, it } from "vitest";
import { Bytes, Timestamp, deleteDoc, doc, getDoc, serverTimestamp, setDoc, updateDoc, writeBatch } from "firebase/firestore";
import { CHUNK_MAX, W, assertFails, assertSucceeds, audioChunkData, audioLessonData, dbFor, useRulesEnvironment } from "./harness";

/** Audio lessons of a pack (packs/{pid}/audio/{aid} and its chunks): staff make them, whoever can read the pack plays them. */
useRulesEnvironment("demo-learning-os-audio");

const ws = (path: string) => `workspaces/${W}/${path}`;
const tessa = () => dbFor("teacher");
const lena = () => dbFor("learner");
const liam = () => dbFor("learner2"); // batch b2, not in the batch asgpack is assigned to
const olive = () => dbFor("owner");

async function make(pid: string, aid: string, chunks = 2, over: Record<string, unknown> = {}) {
  const db = tessa();
  const batch = writeBatch(db);
  batch.set(doc(db, ws(`packs/${pid}/audio/${aid}`)), audioLessonData({ chunkCount: chunks, ...over }));
  for (let i = 0; i < chunks; i++) batch.set(doc(db, ws(`packs/${pid}/audio/${aid}/chunks/${i}`)), audioChunkData(i, 600));
  return batch.commit();
}

describe("audio lessons", () => {
  it("staff write a lesson and all its chunks in one batch", async () => {
    await assertSucceeds(make("pubpack", "l1"));
    await assertSucceeds(getDoc(doc(tessa(), ws("packs/pubpack/audio/l1"))));
  });

  it("a lesson can be written on a draft pack, but a learner cannot read it there", async () => {
    await assertSucceeds(make("drfpack", "l1", 1));
    await assertFails(getDoc(doc(lena(), ws("packs/drfpack/audio/l1"))));
    await assertFails(getDoc(doc(lena(), ws("packs/drfpack/audio/l1/chunks/0"))));
    await assertSucceeds(getDoc(doc(tessa(), ws("packs/drfpack/audio/l1/chunks/0"))));
  });

  it("learners read a lesson of a pack published to them, and of an assigned pack only in their batch", async () => {
    await make("pubpack", "l1");
    await make("asgpack", "l1");
    await assertSucceeds(getDoc(doc(lena(), ws("packs/pubpack/audio/l1"))));
    await assertSucceeds(getDoc(doc(lena(), ws("packs/pubpack/audio/l1/chunks/1"))));
    await assertSucceeds(getDoc(doc(lena(), ws("packs/asgpack/audio/l1/chunks/0"))));
    await assertFails(getDoc(doc(liam(), ws("packs/asgpack/audio/l1"))));
    await assertFails(getDoc(doc(liam(), ws("packs/asgpack/audio/l1/chunks/0"))));
  });

  it("strangers and signed-out visitors read nothing", async () => {
    await make("pubpack", "l1");
    await assertFails(getDoc(doc(dbFor("other"), ws("packs/pubpack/audio/l1"))));
    await assertFails(getDoc(doc(dbFor("anon"), ws("packs/pubpack/audio/l1/chunks/0"))));
  });

  it("learners cannot write or delete a lesson", async () => {
    await make("pubpack", "l1");
    const db = lena();
    await assertFails(setDoc(doc(db, ws("packs/pubpack/audio/l2")), audioLessonData({ createdBy: "lena" })));
    await assertFails(setDoc(doc(db, ws("packs/pubpack/audio/l1/chunks/5")), audioChunkData(5)));
    await assertFails(deleteDoc(doc(db, ws("packs/pubpack/audio/l1"))));
    await assertFails(deleteDoc(doc(db, ws("packs/pubpack/audio/l1/chunks/0"))));
  });

  it("a lesson is never edited, but staff can delete it and its chunks", async () => {
    await make("pubpack", "l1");
    await assertFails(updateDoc(doc(tessa(), ws("packs/pubpack/audio/l1")), { title: "Changed" }));
    await assertFails(setDoc(doc(tessa(), ws("packs/pubpack/audio/l1/chunks/0")), audioChunkData(0, 20)));
    const gone = writeBatch(tessa());
    gone.delete(doc(tessa(), ws("packs/pubpack/audio/l1")));
    gone.delete(doc(tessa(), ws("packs/pubpack/audio/l1/chunks/0")));
    gone.delete(doc(tessa(), ws("packs/pubpack/audio/l1/chunks/1")));
    await assertSucceeds(gone.commit());
    await assertSucceeds(make("pubpack", "l1"));
  });

  it("the lesson document is checked: its author, its time, its fields and its limits", async () => {
    const ref = (aid: string) => doc(tessa(), ws(`packs/pubpack/audio/${aid}`));
    await assertFails(setDoc(ref("a1"), audioLessonData({ createdBy: "olive" })));
    await assertFails(setDoc(ref("a2"), audioLessonData({ createdAt: Timestamp.fromMillis(1000) })));
    await assertFails(setDoc(ref("a3"), audioLessonData({ extra: true })));
    await assertFails(setDoc(ref("a4"), audioLessonData({ mode: "podcast" })));
    await assertFails(setDoc(ref("a5"), audioLessonData({ codec: "mp3" })));
    await assertFails(setDoc(ref("a6"), audioLessonData({ chunkCount: 9 })));
    await assertFails(setDoc(ref("a7"), audioLessonData({ chunkCount: 1, bytes: CHUNK_MAX + 1 })));
    await assertFails(setDoc(ref("a8"), audioLessonData({ durationMs: 1_800_001 })));
    await assertFails(setDoc(ref("a9"), audioLessonData({ lines: [] })));
    await assertFails(setDoc(ref("b1"), audioLessonData({ lines: Array.from({ length: 401 }, () => ({ speaker: "A", text: "x", startMs: 0 })) })));
    await assertFails(setDoc(ref("b2"), audioLessonData({ title: "" })));
    await assertFails(setDoc(ref("b3"), audioLessonData({ checksum: "nothex" })));
    await assertFails(setDoc(ref("Bad Id"), audioLessonData()));
    // Not for a pack that does not exist.
    await assertFails(setDoc(doc(tessa(), ws("packs/nopack/audio/l1")), audioLessonData()));
  });

  it("a chunk needs its lesson in the same batch, a free slot, the right size and its own index", async () => {
    // No lesson at all.
    await assertFails(setDoc(doc(tessa(), ws("packs/pubpack/audio/orphan/chunks/0")), audioChunkData(0)));
    const chunk = (c: string, data: Record<string, unknown>, chunkCount = 2) => {
      const batch = writeBatch(tessa());
      batch.set(doc(tessa(), ws("packs/pubpack/audio/t1")), audioLessonData({ chunkCount }));
      batch.set(doc(tessa(), ws(`packs/pubpack/audio/t1/chunks/${c}`)), data);
      return batch.commit();
    };
    await assertFails(chunk("2", audioChunkData(2))); // the lesson has two slots: 0 and 1
    await assertFails(chunk("0", audioChunkData(1))); // the id and the index disagree
    await assertFails(chunk("0", audioChunkData(0, CHUNK_MAX + 1)));
    await assertFails(chunk("0", audioChunkData(0, 10, { bytes: 11 })));
    await assertFails(chunk("0", { ...audioChunkData(0), payload: Bytes.fromUint8Array(new Uint8Array(0)), bytes: 0 }));
    await assertFails(chunk("0", audioChunkData(0, 10, { type: "audio" })));
    await assertFails(chunk("0", audioChunkData(0, 10, { checksum: "x" })));
    await assertSucceeds(chunk("0", audioChunkData(0, CHUNK_MAX)));
  });

  it("the owner can delete a lesson as well", async () => {
    await make("pubpack", "l1");
    await assertSucceeds(deleteDoc(doc(olive(), ws("packs/pubpack/audio/l1"))));
  });

  it("an audio lesson never changes the published version it was written from", async () => {
    await make("pubpack", "l1");
    await assertFails(
      setDoc(doc(tessa(), ws("packs/pubpack/versions/1/chunks/audio-9")), {
        type: "audio",
        index: 9,
        payload: Bytes.fromUint8Array(new Uint8Array(5)),
        bytes: 5,
        checksum: "a".repeat(64),
        createdAt: serverTimestamp(),
      }),
    );
  });
});
