import { describe, expect, it } from "vitest";
import { collection, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, updateDoc, where, writeBatch } from "firebase/firestore";
import { INV_LEARNER, SHARE, W, assertFails, assertSucceeds, dbFor, dbOf, memberData, packData, seedMember, shareData, useRulesEnvironment } from "./harness";
import { allowRejoin, leaveWorkspace, removeMember } from "../../apps/web/src/workspace/groups";

/**
 * Copy-by-link grants (MD-341), removal and leaving (MD-340), and the monthly per-learner meter (MD-342).
 * Workspace W: owner olive, admin adam, teacher tessa (b1), learners lena (b1) and liam (b2). `SHARE` points at version 1 of
 * `pubpack` and was made by tessa. `rita` belongs to no workspace.
 */
useRulesEnvironment("demo-learning-os-sharing");

const denied = (promise: Promise<unknown>) => expect(promise).rejects.toMatchObject({ code: "denied" });
const ws = (path: string) => `workspaces/${W}/${path}`;
const olive = () => dbFor("owner");
const adam = () => dbFor("admin");
const tessa = () => dbFor("teacher");
const lena = () => dbFor("learner");
const liam = () => dbFor("learner2");
const rita = () => dbOf("rita");

const grant = (uid: string, over: Record<string, unknown> = {}) => ({ uid, pid: "pubpack", version: 1, token: SHARE, createdAt: serverTimestamp(), ...over });
const grantRef = (db: ReturnType<typeof rita>, uid = "rita", pid = "pubpack") => doc(db, ws(`grants/${uid}_${pid}`));
const policy = (on: boolean) => updateDoc(doc(olive(), "workspaces", W), { policy: { allowLinkSharing: on, deviceOnly: false } });

describe("copy-by-link: a recipient outside the workspace reads the shared version", () => {
  const readable = async (db = rita()) => {
    await assertSucceeds(getDoc(doc(db, ws("packs/pubpack"))));
    await assertSucceeds(getDoc(doc(db, ws("packs/pubpack/versions/1"))));
    await assertSucceeds(getDoc(doc(db, ws("packs/pubpack/versions/1/chunks/concepts-0"))));
  };
  const closed = async (db = rita()) => {
    await assertFails(getDoc(doc(db, ws("packs/pubpack"))));
    await assertFails(getDoc(doc(db, ws("packs/pubpack/versions/1"))));
    await assertFails(getDoc(doc(db, ws("packs/pubpack/versions/1/chunks/concepts-0"))));
  };

  it("cannot read anything before presenting the token, and can after", async () => {
    await closed();
    await assertSucceeds(getDoc(doc(rita(), `shares/${SHARE}`)));
    await assertSucceeds(setDoc(grantRef(rita()), grant("rita")));
    await readable();
  });

  it("reads only the shared version of the shared pack", async () => {
    await assertSucceeds(setDoc(grantRef(rita()), grant("rita")));
    await assertFails(getDoc(doc(rita(), ws("packs/pubpack/versions/2")))); // a draft
    await assertFails(getDoc(doc(rita(), ws("packs/asgpack"))));
    await assertFails(getDoc(doc(rita(), ws("packs/asgpack/versions/1/chunks/concepts-0"))));
    await assertFails(getDoc(doc(rita(), ws("members/lena"))));
    await assertFails(getDoc(doc(rita(), ws("assignments/a2"))));
    await assertFails(getDoc(doc(rita(), "workspaces", W)));
    await assertFails(setDoc(doc(rita(), ws("packs/pubpack")), packData({ createdBy: "rita" })));
  });

  it("covers only the version the link names, even when the pack moves on", async () => {
    await assertSucceeds(setDoc(doc(tessa(), `shares/ShareRetiredPackAAAAAA`), shareData({ createdBy: "tessa", pid: "retpack", version: 2 })));
    const db = rita();
    await assertSucceeds(setDoc(grantRef(db, "rita", "retpack"), grant("rita", { pid: "retpack", version: 2, token: "ShareRetiredPackAAAAAA" })));
    await assertSucceeds(getDoc(doc(db, ws("packs/retpack/versions/2"))));
    await assertSucceeds(getDoc(doc(db, ws("packs/retpack/versions/2/chunks/concepts-0"))));
    await assertFails(getDoc(doc(db, ws("packs/retpack/versions/3"))));
    await assertFails(getDoc(doc(db, ws("packs/retpack/versions/3/chunks/concepts-0"))));
    await assertFails(getDoc(doc(db, ws("packs/retpack/versions/1"))));
  });

  it("refuses a grant that does not match the link, is forged, or is made by a guest", async () => {
    const db = rita();
    await assertFails(setDoc(grantRef(db, "rita", "asgpack"), grant("rita", { pid: "asgpack" }))); // link is for pubpack
    await assertFails(setDoc(grantRef(db), grant("rita", { version: 2 })));
    await assertFails(setDoc(grantRef(db), grant("rita", { token: "NoSuchShareTokenAAAAAAA" })));
    await assertFails(setDoc(grantRef(db), grant("rita", { uid: "tessa" })));
    await assertFails(setDoc(grantRef(db), grant("rita", { extra: 1 })));
    await assertFails(setDoc(grantRef(db), grant("rita", { createdAt: new Date(0) })));
    await assertFails(setDoc(doc(db, ws("grants/someone_pubpack")), grant("rita")));
    await assertFails(setDoc(grantRef(dbFor("guest"), "gus"), grant("gus")));
    await assertFails(setDoc(grantRef(dbFor("anon"), "x"), grant("x")));
    // A grant cannot be edited into another pack, and nobody else can read or delete it.
    await assertSucceeds(setDoc(grantRef(db), grant("rita")));
    await assertFails(updateDoc(grantRef(db), { version: 3 }));
    await assertFails(getDoc(grantRef(lena(), "rita")));
    await assertFails(deleteDoc(grantRef(dbOf("mallory"), "rita")));
    await assertSucceeds(getDoc(grantRef(adam(), "rita")));
  });

  it("stops when the link is revoked, link sharing is switched off, or the sharer is removed or demoted", async () => {
    await assertSucceeds(setDoc(grantRef(rita()), grant("rita")));
    await readable();
    await policy(false);
    await closed();
    await policy(true);
    await readable();
    await assertSucceeds(updateDoc(doc(olive(), ws("members/tessa")), { role: "learner", batchIds: ["b1"] }));
    await closed();
    await assertFails(getDoc(doc(rita(), `shares/${SHARE}`)));
    await assertSucceeds(updateDoc(doc(olive(), ws("members/tessa")), { role: "teacher", batchIds: ["b1"] }));
    await readable();
    await removeMember(adam(), W, "tessa");
    await closed();
  });

  it("stops when the link is deleted, and no new grant can be made from a deleted or removed sharer's link", async () => {
    await assertSucceeds(setDoc(grantRef(rita()), grant("rita")));
    await assertSucceeds(deleteDoc(doc(adam(), `shares/${SHARE}`)));
    await closed();
    await assertFails(setDoc(grantRef(dbOf("rob"), "rob"), grant("rob")));
  });

  it("does not come back when the revoked token is created again for another pack or in another workspace", async () => {
    await assertSucceeds(setDoc(grantRef(rita()), grant("rita")));
    await assertSucceeds(deleteDoc(doc(adam(), `shares/${SHARE}`)));
    await closed();
    // Same token, another pack in W.
    await assertSucceeds(setDoc(doc(tessa(), `shares/${SHARE}`), shareData({ createdBy: "tessa", pid: "asgpack" })));
    await closed();
    await assertSucceeds(deleteDoc(doc(adam(), `shares/${SHARE}`)));
    // Same token, same pack, another version.
    await assertSucceeds(setDoc(doc(tessa(), `shares/${SHARE}`), shareData({ createdBy: "tessa", pid: "retpack", version: 2 })));
    await closed();
  });

  it("lets the recipient or an Admin clear a grant", async () => {
    await assertSucceeds(setDoc(grantRef(rita()), grant("rita")));
    await assertSucceeds(deleteDoc(grantRef(rita())));
    await closed();
    await assertSucceeds(setDoc(grantRef(rita()), grant("rita")));
    await assertSucceeds(deleteDoc(grantRef(adam(), "rita")));
    await closed();
  });

  it("does not let a draft or archived pack through a live link", async () => {
    await assertSucceeds(setDoc(grantRef(rita()), grant("rita")));
    await assertSucceeds(updateDoc(doc(tessa(), ws("packs/pubpack")), { visibility: "archived", updatedAt: serverTimestamp() }));
    await assertFails(getDoc(doc(rita(), ws("packs/pubpack"))));
  });
});

describe("removing a member and leaving", () => {
  const joinAgain = (uid: string) => {
    const db = dbOf(uid);
    const batch = writeBatch(db);
    batch.set(doc(db, ws(`members/${uid}`)), memberData("learner", { uid, inviteCode: INV_LEARNER }));
    batch.update(doc(db, ws(`invites/${INV_LEARNER}`)), { uses: 1 });
    return batch.commit();
  };
  const markerAlone = (db: ReturnType<typeof adam>, uid: string) => setDoc(doc(db, ws(`removed/${uid}`)), { removedAt: serverTimestamp() });

  it("blocks a removed learner from rejoining with a multi-use link until an Admin clears the marker", async () => {
    await assertSucceeds(removeMember(adam(), W, "lena"));
    await assertFails(joinAgain("lena"));
    await assertSucceeds(getDoc(doc(lena(), ws("removed/lena"))));
    await assertFails(getDoc(doc(liam(), ws("removed/lena"))));
    await assertFails(deleteDoc(doc(lena(), ws("removed/lena"))));
    await assertSucceeds(allowRejoin(adam(), W, "lena"));
    await assertSucceeds(joinAgain("lena"));
  });

  it("a stranger can still join with the same link", async () => {
    await assertSucceeds(joinAgain("newbie"));
  });

  it("refuses a removal without the marker, a marker without the removal, and a marker for the wrong person", async () => {
    await assertFails(deleteDoc(doc(adam(), ws("members/lena"))));
    await assertFails(markerAlone(adam(), "lena")); // member still exists
    await assertFails(markerAlone(adam(), "nobody")); // not a member
    await denied(removeMember(tessa(), W, "lena")); // a Teacher cannot remove
    await denied(removeMember(adam(), W, "olive")); // never the Owner
    await denied(removeMember(adam(), W, "adam")); // an Admin cannot remove themselves this way
    const batch = writeBatch(lena());
    batch.delete(doc(lena(), ws("members/liam")));
    batch.set(doc(lena(), ws("removed/liam")), { removedAt: serverTimestamp() });
    await assertFails(batch.commit());
  });

  it("only the Owner removes an Admin", async () => {
    await seedMember(W, "alma", "admin");
    await denied(removeMember(adam(), W, "alma"));
    await assertSucceeds(removeMember(olive(), W, "alma"));
    await assertSucceeds(removeMember(olive(), W, "tessa"));
  });

  it("refuses an unknown field on a marker and a marker that is edited", async () => {
    const bad = writeBatch(adam());
    bad.delete(doc(adam(), ws("members/lena")));
    bad.set(doc(adam(), ws("removed/lena")), { removedAt: serverTimestamp(), why: "x" });
    await assertFails(bad.commit());
    await assertSucceeds(removeMember(adam(), W, "lena"));
    await assertFails(updateDoc(doc(adam(), ws("removed/lena")), { removedAt: serverTimestamp() }));
    await denied(allowRejoin(tessa(), W, "lena"));
    await denied(allowRejoin(dbOf("mallory"), W, "lena"));
  });

  it("lets a learner, teacher or admin leave, and never the Owner", async () => {
    await assertSucceeds(leaveWorkspace(lena(), W, "lena"));
    await assertFails(getDoc(doc(lena(), ws("packs/pubpack"))));
    await assertSucceeds(leaveWorkspace(tessa(), W, "tessa"));
    await assertSucceeds(leaveWorkspace(adam(), W, "adam"));
    await denied(leaveWorkspace(olive(), W, "olive"));
    await denied(leaveWorkspace(liam(), W, "lena")); // someone else's membership
    await denied(leaveWorkspace(rita(), W, "rita"));
  });

  it("a person who left on their own can rejoin with a valid invite", async () => {
    await assertSucceeds(leaveWorkspace(lena(), W, "lena"));
    await assertSucceeds(joinAgain("lena"));
  });
});

describe("workspaces/{wid}/usageByUser (monthly meter)", () => {
  const row = (uid: string, over: Record<string, unknown> = {}) => ({ uid, month: "202611", deviceCalls: 4, cloudCalls: 1, costEstMicros: 120, updatedAt: serverTimestamp(), ...over });
  const ref = (db: ReturnType<typeof lena>, key: string) => doc(db, ws(`usageByUser/${key}`));

  it("lets a member write their own month and read it", async () => {
    await assertSucceeds(setDoc(ref(lena(), "lena_202611"), row("lena")));
    await assertSucceeds(updateDoc(ref(lena(), "lena_202611"), { cloudCalls: 2, updatedAt: serverTimestamp() }));
    await assertSucceeds(getDoc(ref(lena(), "lena_202611")));
    await assertSucceeds(getDoc(ref(lena(), "lena_202612"))); // not there yet: a clean "not found"
    await assertSucceeds(setDoc(ref(tessa(), "tessa_202611"), row("tessa")));
  });

  it("lets Owner and Admin read everyone's, and nobody else", async () => {
    await assertSucceeds(setDoc(ref(lena(), "lena_202611"), row("lena")));
    await assertSucceeds(getDoc(ref(adam(), "lena_202611")));
    await assertSucceeds(getDoc(ref(olive(), "lena_202611")));
    await assertFails(getDoc(ref(tessa(), "lena_202611")));
    await assertFails(getDoc(ref(liam(), "lena_202611")));
    await assertFails(getDoc(ref(rita(), "lena_202611")));
    await assertFails(getDoc(ref(dbFor("anon"), "lena_202611")));
    await assertSucceeds(getDocs(collection(adam(), ws("usageByUser"))));
    await assertFails(getDocs(collection(tessa(), ws("usageByUser"))));
    await assertFails(getDocs(query(collection(liam(), ws("usageByUser")), where("uid", "==", "lena"))));
  });

  it("refuses writing for someone else, a mismatched key, a bad month, bad numbers, extra fields or an old clock", async () => {
    await assertFails(setDoc(ref(lena(), "liam_202611"), row("liam")));
    await assertFails(setDoc(ref(lena(), "lena_202611"), row("liam")));
    await assertFails(setDoc(ref(lena(), "lena_202610"), row("lena")));
    await assertFails(setDoc(ref(lena(), "lena_202613"), row("lena", { month: "202613" })));
    await assertFails(setDoc(ref(lena(), "lena_2026-11"), row("lena", { month: "2026-11" })));
    await assertFails(setDoc(ref(lena(), "lena_202611"), row("lena", { cloudCalls: -1 })));
    await assertFails(setDoc(ref(lena(), "lena_202611"), row("lena", { costEstMicros: 1.5 })));
    await assertFails(setDoc(ref(lena(), "lena_202611"), row("lena", { extra: 1 })));
    await assertFails(setDoc(ref(lena(), "lena_202611"), row("lena", { updatedAt: new Date(0) })));
    await assertFails(setDoc(ref(rita(), "rita_202611"), row("rita")));
    await assertFails(setDoc(ref(dbFor("anon"), "x_202611"), row("x")));
  });

  it("does not let Admin or others edit a learner's row or change its owner or month", async () => {
    await assertSucceeds(setDoc(ref(lena(), "lena_202611"), row("lena")));
    await assertFails(updateDoc(ref(adam(), "lena_202611"), { cloudCalls: 0, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref(liam(), "lena_202611"), { cloudCalls: 0, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref(lena(), "lena_202611"), { uid: "liam", updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref(lena(), "lena_202611"), { month: "202612", updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(ref(lena(), "lena_202611"), { cloudCalls: 3 })); // no server time
  });

  it("lets the learner or an Admin delete a row, not others", async () => {
    await assertSucceeds(setDoc(ref(lena(), "lena_202611"), row("lena")));
    await assertFails(deleteDoc(ref(tessa(), "lena_202611")));
    await assertFails(deleteDoc(ref(liam(), "lena_202611")));
    await assertSucceeds(deleteDoc(ref(adam(), "lena_202611")));
    await assertSucceeds(setDoc(ref(lena(), "lena_202611"), row("lena")));
    await assertSucceeds(deleteDoc(ref(lena(), "lena_202611")));
  });

  it("stops a removed member writing or reading", async () => {
    await assertSucceeds(setDoc(ref(lena(), "lena_202611"), row("lena")));
    await assertSucceeds(removeMember(adam(), W, "lena"));
    await assertFails(getDoc(ref(lena(), "lena_202611")));
    await assertFails(updateDoc(ref(lena(), "lena_202611"), { cloudCalls: 9, updatedAt: serverTimestamp() }));
  });
});
