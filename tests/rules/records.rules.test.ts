import { describe, expect, it } from "vitest";
import { Timestamp, deleteDoc, doc, getDoc, getDocs, collection, query, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";
import { assertFails, assertSucceeds, dbFor, dbOf, useRulesEnvironment } from "./harness";

/**
 * users/{uid}/records: the rebuilt app's courses, packs, sources, passage chunks, threads, messages and personal notes, one
 * envelope each.
 * `lena` is a signed-in learner, `gus` a guest (anonymous), `otto` another signed-in person. Only the owner may touch their
 * records, never a guest, and every limit the schema states is enforced here.
 */
useRulesEnvironment("demo-learning-os-records");

const rec = (over: Record<string, unknown> = {}) => ({
  kind: "course",
  ref: "c1",
  body: JSON.stringify({ id: "c1", title: "Operating Systems" }),
  rev: 100,
  updatedAt: serverTimestamp(),
  ...over,
});
const path = (uid: string, key: string) => ["users", uid, "records", key] as const;
const lena = () => dbFor("learner");
const put = (key: string, data: Record<string, unknown>, db = lena(), uid = "lena") => setDoc(doc(db, ...path(uid, key)), data);

describe("who can use records", () => {
  it("the signed-in owner can write, read, list and delete their own", async () => {
    await assertSucceeds(put("course~c1", rec()));
    expect((await getDoc(doc(lena(), ...path("lena", "course~c1")))).get("rev")).toBe(100);
    expect((await getDocs(query(collection(lena(), "users", "lena", "records")))).size).toBe(1);
    await assertSucceeds(deleteDoc(doc(lena(), ...path("lena", "course~c1"))));
  });

  it("another person cannot read, list, write or delete them", async () => {
    await put("course~c1", rec());
    const otto = dbFor("other");
    await assertFails(getDoc(doc(otto, ...path("lena", "course~c1"))));
    await assertFails(getDocs(collection(otto, "users", "lena", "records")));
    await assertFails(put("course~c2", rec({ ref: "c2" }), otto, "lena"));
    await assertFails(updateDoc(doc(otto, ...path("lena", "course~c1")), { rev: 200, updatedAt: serverTimestamp() }));
    await assertFails(deleteDoc(doc(otto, ...path("lena", "course~c1"))));
  });

  it("nobody signed out can", async () => {
    await assertFails(put("course~c1", rec(), dbFor("anon")));
    await assertFails(getDoc(doc(dbFor("anon"), ...path("lena", "course~c1"))));
  });

  it("a guest cannot write or read even their own (guests stay on the device)", async () => {
    await assertFails(put("course~c1", rec(), dbFor("guest"), "gus"));
    await assertFails(getDoc(doc(dbFor("guest"), ...path("gus", "course~c1"))));
    await assertFails(getDocs(collection(dbFor("guest"), "users", "gus", "records")));
  });
});

describe("what a record may hold", () => {
  it("the document id must match the kind, the parent and the ref", async () => {
    await assertFails(put("course~other", rec()));
    await assertFails(put("c1", rec()));
    await assertSucceeds(put("chunk~s1~0", rec({ kind: "chunk", ref: "0", parent: "s1" })));
    await assertFails(put("chunk~s2~0", rec({ kind: "chunk", ref: "0", parent: "s1" })));
    await assertSucceeds(put("message~t1~m1", rec({ kind: "message", ref: "m1", parent: "t1" })));
    await assertFails(put("message~m1", rec({ kind: "message", ref: "m1" })));
    await assertFails(put("course~c1", rec({ parent: "t1" })));
  });

  it("only the seven kinds, only the known fields, and a safe id", async () => {
    await assertFails(put("job~j1", rec({ kind: "job", ref: "j1" })));
    await assertFails(put("course~c1", rec({ admin: true })));
    await assertFails(put("course~a.b", rec({ ref: "a.b" })));
    await assertFails(put("course~" + "x".repeat(65), rec({ ref: "x".repeat(65) })));
    const { rev: _rev, ...missing } = rec();
    await assertFails(put("course~c1", missing));
  });

  it("body limits are per kind", async () => {
    await assertSucceeds(put("course~c1", rec({ body: "x".repeat(300_000) })));
    await assertFails(put("course~c1", rec({ body: "x".repeat(300_001) })));
    await assertSucceeds(put("source~s1", rec({ kind: "source", ref: "s1", body: "x".repeat(20_000) })));
    await assertFails(put("source~s1", rec({ kind: "source", ref: "s1", body: "x".repeat(20_001) })));
    await assertFails(put("thread~t1", rec({ kind: "thread", ref: "t1", body: "x".repeat(20_001) })));
    await assertFails(put("message~t1~m1", rec({ kind: "message", ref: "m1", parent: "t1", body: "x".repeat(250_001) })));
  });

  it("types: body is text, the clock is a bounded whole number, the time is the server's", async () => {
    await assertFails(put("course~c1", rec({ body: { a: 1 } })));
    await assertFails(put("course~c1", rec({ rev: "100" })));
    await assertFails(put("course~c1", rec({ rev: -1 })));
    await assertFails(put("course~c1", rec({ rev: 1.5 })));
    await assertFails(put("course~c1", rec({ rev: 10_000_000_000_000 })));
    await assertFails(put("course~c1", rec({ updatedAt: Timestamp.fromDate(new Date("2020-01-01")) })));
  });

  it("a deleted marker is empty", async () => {
    await assertSucceeds(put("course~c1", rec({ body: "", deleted: true })));
    await assertFails(put("course~c2", rec({ ref: "c2", deleted: true })));
    await assertFails(put("course~c3", rec({ ref: "c3", body: "", deleted: false })));
  });
});

describe("updates", () => {
  const edit = (over: Record<string, unknown>) => updateDoc(doc(lena(), ...path("lena", "course~c1")), { updatedAt: serverTimestamp(), ...over });

  it("a newer or equal clock is accepted, an older one is refused", async () => {
    await put("course~c1", rec({ rev: 100 }));
    await assertSucceeds(edit({ rev: 100, body: "{}" }));
    await assertSucceeds(edit({ rev: 150 }));
    await assertFails(edit({ rev: 149 }));
    expect((await getDoc(doc(lena(), ...path("lena", "course~c1")))).get("rev")).toBe(150);
  });

  it("the kind, ref and parent never change", async () => {
    await put("course~c1", rec());
    await assertFails(edit({ kind: "pack" }));
    await assertFails(edit({ ref: "c2" }));
    await put("chunk~s1~0", rec({ kind: "chunk", ref: "0", parent: "s1" }));
    await assertFails(updateDoc(doc(lena(), ...path("lena", "chunk~s1~0")), { parent: "s2", updatedAt: serverTimestamp() }));
  });

  it("a record can be turned into a deleted marker and back", async () => {
    await put("course~c1", rec({ rev: 100 }));
    await assertSucceeds(edit({ body: "", deleted: true, rev: 200 }));
    await assertSucceeds(put("course~c1", rec({ rev: 300 })));
    expect((await getDoc(doc(lena(), ...path("lena", "course~c1")))).get("deleted")).toBeUndefined();
  });

  it("a person's records do not appear under another person's id", async () => {
    await put("course~c1", rec());
    expect((await getDocs(collection(dbOf("otto"), "users", "otto", "records"))).size).toBe(0);
  });
});

describe("personal notes and highlights (claim notes-private)", () => {
  const note = (over: Record<string, unknown> = {}) =>
    rec({ kind: "note", ref: "n1", body: JSON.stringify({ id: "n1", source: "highlight", text: "", quote: "stroke volume" }), ...over });

  it("the learner can save, read, list and delete their own note", async () => {
    await assertSucceeds(put("note~n1", note()));
    expect((await getDoc(doc(lena(), ...path("lena", "note~n1")))).get("kind")).toBe("note");
    await assertSucceeds(deleteDoc(doc(lena(), ...path("lena", "note~n1"))));
  });

  it("the owner, an admin and a teacher of the learner's own workspace cannot read, list, write or delete it", async () => {
    await put("note~n1", note());
    for (const actor of ["owner", "admin", "teacher", "learner2"] as const) {
      const staff = dbFor(actor);
      await assertFails(getDoc(doc(staff, ...path("lena", "note~n1"))));
      await assertFails(getDocs(collection(staff, "users", "lena", "records")));
      await assertFails(put("note~n2", note({ ref: "n2" }), staff, "lena"));
      await assertFails(updateDoc(doc(staff, ...path("lena", "note~n1")), { rev: 200, updatedAt: serverTimestamp() }));
      await assertFails(deleteDoc(doc(staff, ...path("lena", "note~n1"))));
    }
  });

  it("a guest's notes never reach the server", async () => {
    await assertFails(put("note~n1", note(), dbFor("guest"), "gus"));
  });

  it("a note has no parent and its own body limit", async () => {
    await assertSucceeds(put("note~n1", note({ body: "x".repeat(40_000) })));
    await assertFails(put("note~n1", note({ body: "x".repeat(40_001) })));
    await assertFails(put("note~c1~n1", note({ parent: "c1" })));
  });
});
