import { describe } from "vitest";
import {
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import {
  ADMINS,
  INV_ADMIN,
  INV_B1,
  INV_LEARNER,
  INV_NEW,
  INV_TEACHER,
  MEMBERS,
  SHARE,
  SHARE_NEW,
  SIGNED_IN,
  STAFF,
  W,
  assignmentData,
  batchData,
  chunkData,
  eventsData,
  deviceData,
  noteData,
  profileData,
  stateData,
  usageData,
  inviteData,
  matrix,
  memberData,
  packData,
  progressData,
  shareData,
  sourceData,
  useRulesEnvironment,
  versionData,
  type Actor,
} from "./harness";

/**
 * The role x collection x operation matrix. Every case below is run for all eight callers:
 * Owner, Admin, Teacher, Learner (in batch b1), a Learner in another batch (b2), a member of a
 * different workspace, a guest (anonymous sign-in) and a signed-out visitor.
 * Workspace W is a group workspace: owner olive, admin adam, teacher tessa (b1), learners lena (b1) and liam (b2).
 */
useRulesEnvironment("demo-learning-os-matrix");

const ws = (path: string) => `workspaces/${W}/${path}`;

describe("workspaces/{wid}", () => {
  matrix("read the workspace", (db) => getDoc(doc(db, "workspaces", W)), MEMBERS);
  matrix("rename the workspace (update)", (db) => updateDoc(doc(db, "workspaces", W), { name: "Renamed" }), ADMINS);
  matrix(
    "change the workspace policy (update)",
    (db) => updateDoc(doc(db, "workspaces", W), { policy: { allowLinkSharing: false, deviceOnly: true } }),
    ADMINS,
  );
  matrix("delete the workspace document", (db) => deleteDoc(doc(db, "workspaces", W)), []);
  matrix("close the workspace (the Owner's delete)", (db) => updateDoc(doc(db, "workspaces", W), { closedAt: serverTimestamp() }), ["owner"]);
  matrix(
    "create a group workspace",
    async (db, uid) => {
      const id = `NewGroup${uid || "anon"}AAAAAAAAAAAA`.slice(0, 24);
      const batch = writeBatch(db);
      batch.set(doc(db, "workspaces", id), { name: "New", type: "group", ownerUid: uid, plan: "free", createdAt: serverTimestamp() });
      batch.set(doc(db, "workspaces", id, "members", uid || "x"), memberData("owner", { uid }));
      return batch.commit();
    },
    SIGNED_IN,
  );
});

describe("workspaces/{wid}/members/{uid}", () => {
  matrix("read a learner's membership", (db) => getDoc(doc(db, ws("members/lena"))), [...STAFF, "learner"]);
  matrix("read the owner's membership", (db) => getDoc(doc(db, ws("members/olive"))), STAFF);
  matrix(
    "list the members",
    (db) => getDocs(collection(db, ws("members"))),
    STAFF,
  );
  matrix(
    "change a learner's role to teacher (update)",
    (db) => updateDoc(doc(db, ws("members/lena")), { role: "teacher" }),
    ADMINS,
  );
  matrix(
    "move a learner to another batch (update)",
    (db) => updateDoc(doc(db, ws("members/lena")), { batchIds: ["b2"] }),
    ADMINS,
  );
  matrix("change an admin's role (update)", (db) => updateDoc(doc(db, ws("members/adam")), { role: "teacher" }), ["owner"]);
  matrix("promote someone to admin (update)", (db) => updateDoc(doc(db, ws("members/lena")), { role: "admin" }), ["owner"]);
  matrix("promote someone to owner (update)", (db) => updateDoc(doc(db, ws("members/lena")), { role: "owner" }), []);
  matrix("change the owner's role (update)", (db) => updateDoc(doc(db, ws("members/olive")), { role: "learner" }), []);
  matrix(
    "change your own role (update)",
    (db, uid) => updateDoc(doc(db, ws(`members/${uid}`)), { role: uid === "lena" || uid === "liam" ? "owner" : "learner" }),
    [],
  );
  const removal = (db: Parameters<typeof doc>[0], uid: string) => {
    const batch = writeBatch(db);
    batch.delete(doc(db, ws(`members/${uid}`)));
    batch.set(doc(db, ws(`removed/${uid}`)), { removedAt: serverTimestamp() });
    return batch.commit();
  };
  matrix("remove a learner (delete + marker)", (db) => removal(db, "lena"), ADMINS);
  matrix("remove an admin (delete + marker)", (db) => removal(db, "adam"), ["owner"]);
  matrix("remove the owner (delete + marker)", (db) => removal(db, "olive"), []);
  matrix("leave a workspace (delete your own membership)", (db, uid) => deleteDoc(doc(db, ws(`members/${uid}`))), ["admin", "teacher", "learner", "learner2"]);
  matrix(
    "add yourself with an owner role (create)",
    (db, uid) => setDoc(doc(db, ws(`members/${uid || "x"}`)), memberData("owner", { uid })),
    [],
  );
  matrix(
    "add yourself as a learner without an invite (create)",
    (db, uid) => setDoc(doc(db, ws(`members/${uid || "x"}`)), memberData("learner", { uid })),
    [],
  );
  matrix(
    "join with a valid learner invite (create + use count)",
    (db, uid) => {
      const batch = writeBatch(db);
      batch.set(doc(db, ws(`members/${uid || "x"}`)), memberData("learner", { uid, inviteCode: INV_LEARNER }));
      batch.update(doc(db, ws(`invites/${INV_LEARNER}`)), { uses: 1 });
      return batch.commit();
    },
    ["other"],
  );
});

describe("workspaces/{wid}/invites/{code}", () => {
  matrix("fetch one invite by its code (get)", (db) => getDoc(doc(db, ws(`invites/${INV_LEARNER}`))), SIGNED_IN);
  matrix("list all invites", (db) => getDocs(collection(db, ws("invites"))), ["owner"]);
  matrix(
    "list the teacher and learner invites",
    (db) => getDocs(query(collection(db, ws("invites")), where("role", "in", ["teacher", "learner"]))),
    ADMINS,
  );
  matrix(
    "list your own learner invites",
    (db, uid) =>
      getDocs(query(collection(db, ws("invites")), where("createdBy", "==", uid), where("role", "==", "learner"))),
    STAFF,
  );
  matrix(
    "create a workspace-wide learner invite",
    (db, uid) => setDoc(doc(db, ws(`invites/${INV_NEW}`)), inviteData({ createdBy: uid })),
    ADMINS,
  );
  matrix(
    "create a learner invite for batch b1",
    (db, uid) => setDoc(doc(db, ws(`invites/${INV_NEW}`)), inviteData({ createdBy: uid, batchIds: ["b1"] })),
    STAFF,
  );
  matrix(
    "create a learner invite for batch b2 (the teacher is not in b2)",
    (db, uid) => setDoc(doc(db, ws(`invites/${INV_NEW}`)), inviteData({ createdBy: uid, batchIds: ["b2"] })),
    ADMINS,
  );
  matrix(
    "create a teacher invite",
    (db, uid) => setDoc(doc(db, ws(`invites/${INV_NEW}`)), inviteData({ createdBy: uid, role: "teacher", maxUses: 1 })),
    ADMINS,
  );
  matrix(
    "create a multi-use teacher invite",
    (db, uid) => setDoc(doc(db, ws(`invites/${INV_NEW}`)), inviteData({ createdBy: uid, role: "teacher", maxUses: 5 })),
    [],
  );
  matrix(
    "create an admin invite",
    (db, uid) => setDoc(doc(db, ws(`invites/${INV_NEW}`)), inviteData({ createdBy: uid, role: "admin", maxUses: 1 })),
    ["owner"],
  );
  matrix(
    "create an owner invite",
    (db, uid) => setDoc(doc(db, ws(`invites/${INV_NEW}`)), inviteData({ createdBy: uid, role: "owner" })),
    [],
  );
  matrix("disable an invite (update)", (db) => updateDoc(doc(db, ws(`invites/${INV_LEARNER}`)), { disabled: true }), ADMINS);
  matrix("disable a teacher invite (update)", (db) => updateDoc(doc(db, ws(`invites/${INV_TEACHER}`)), { disabled: true }), ADMINS);
  matrix("disable an admin invite (update)", (db) => updateDoc(doc(db, ws(`invites/${INV_ADMIN}`)), { disabled: true }), ["owner"]);
  matrix("read an admin invite's list entry", (db) => getDocs(query(collection(db, ws("invites")), where("role", "==", "admin"))), ["owner"]);
  matrix("disable your own invite (update)", (db) => updateDoc(doc(db, ws(`invites/${INV_B1}`)), { disabled: true }), [...ADMINS, "teacher"]);
  matrix("raise an invite's role (update)", (db) => updateDoc(doc(db, ws(`invites/${INV_LEARNER}`)), { role: "admin" }), []);
  matrix("raise the use limit (update)", (db) => updateDoc(doc(db, ws(`invites/${INV_LEARNER}`)), { maxUses: 1000 }), []);
  matrix("burn a use without joining (update)", (db) => updateDoc(doc(db, ws(`invites/${INV_LEARNER}`)), { uses: 1 }), []);
  matrix("delete an invite", (db) => deleteDoc(doc(db, ws(`invites/${INV_LEARNER}`))), ADMINS);
  matrix("delete an admin invite", (db) => deleteDoc(doc(db, ws(`invites/${INV_ADMIN}`))), ["owner"]);
  matrix("delete your own invite", (db) => deleteDoc(doc(db, ws(`invites/${INV_B1}`))), [...ADMINS, "teacher"]);
});

describe("workspaces/{wid}/batches/{bid}", () => {
  matrix("read batch b1", (db) => getDoc(doc(db, ws("batches/b1"))), [...STAFF, "learner"]);
  matrix("read batch b2", (db) => getDoc(doc(db, ws("batches/b2"))), [...STAFF, "learner2"]);
  matrix("create a batch", (db, uid) => setDoc(doc(db, ws("batches/b3")), batchData({ createdBy: uid })), STAFF);
  matrix("rename a batch (update)", (db) => updateDoc(doc(db, ws("batches/b1")), { name: "Renamed" }), STAFF);
  matrix("delete a batch", (db) => deleteDoc(doc(db, ws("batches/b1"))), STAFF);
});

describe("batches: list", () => {
  matrix("list every batch", (db) => getDocs(collection(db, ws("batches"))), STAFF);
});

describe("workspaces/{wid}/sources/{sid}", () => {
  matrix("read a source", (db) => getDoc(doc(db, ws("sources/s1"))), STAFF);
  matrix("list sources", (db) => getDocs(collection(db, ws("sources"))), STAFF);
  matrix("create a source", (db, uid) => setDoc(doc(db, ws("sources/s2")), sourceData({ createdBy: uid })), STAFF);
  matrix("update a source", (db) => updateDoc(doc(db, ws("sources/s1")), { title: "Edited", updatedAt: serverTimestamp() }), STAFF);
  matrix("delete a source", (db) => deleteDoc(doc(db, ws("sources/s1"))), STAFF);
});

describe("workspaces/{wid}/packs/{pid}", () => {
  matrix("read a published pack", (db) => getDoc(doc(db, ws("packs/pubpack"))), MEMBERS);
  matrix("read a pack assigned to batch b1", (db) => getDoc(doc(db, ws("packs/asgpack"))), [...STAFF, "learner"]);
  matrix("read a draft pack", (db) => getDoc(doc(db, ws("packs/drfpack"))), STAFF);
  matrix(
    "list the published packs",
    (db) => getDocs(query(collection(db, ws("packs")), where("visibility", "==", "published"))),
    MEMBERS,
  );
  matrix("list every pack", (db) => getDocs(collection(db, ws("packs"))), STAFF);
  matrix("create a draft pack", (db, uid) => setDoc(doc(db, ws("packs/newpack")), packData({ createdBy: uid })), STAFF);
  matrix(
    "edit a pack's title (update)",
    (db) => updateDoc(doc(db, ws("packs/pubpack")), { title: "Edited", updatedAt: serverTimestamp() }),
    STAFF,
  );
  matrix(
    "share a pack with another batch (update)",
    (db) => updateDoc(doc(db, ws("packs/asgpack")), { assignedBatchIds: ["b1", "b2"], updatedAt: serverTimestamp() }),
    STAFF,
  );
  matrix("delete a draft pack", (db) => deleteDoc(doc(db, ws("packs/drfpack"))), STAFF);
  matrix("delete a published pack", (db) => deleteDoc(doc(db, ws("packs/pubpack"))), []);
  matrix(
    "archive a published pack (update)",
    (db) => updateDoc(doc(db, ws("packs/pubpack")), { visibility: "archived", updatedAt: serverTimestamp() }),
    STAFF,
  );
});

describe("workspaces/{wid}/packs/{pid}/versions/{v}", () => {
  matrix("read a published version", (db) => getDoc(doc(db, ws("packs/pubpack/versions/1"))), MEMBERS);
  matrix("read a published version of an assigned pack", (db) => getDoc(doc(db, ws("packs/asgpack/versions/1"))), [...STAFF, "learner"]);
  matrix("read a draft version", (db) => getDoc(doc(db, ws("packs/pubpack/versions/2"))), STAFF);
  matrix(
    "create a draft version",
    (db, uid) => setDoc(doc(db, ws("packs/pubpack/versions/3")), versionData(3, { createdBy: uid })),
    STAFF,
  );
  matrix(
    "edit a draft version (update)",
    (db) => updateDoc(doc(db, ws("packs/pubpack/versions/2")), { conceptCount: 5 }),
    STAFF,
  );
  matrix(
    "edit a published version (update)",
    (db) => updateDoc(doc(db, ws("packs/pubpack/versions/1")), { conceptCount: 5 }),
    [],
  );
  matrix(
    "publish a draft version (update)",
    (db) => {
      const batch = writeBatch(db);
      batch.update(doc(db, ws("packs/pubpack/versions/2")), { status: "published", publishedAt: serverTimestamp(), checksum: "b".repeat(64) });
      batch.update(doc(db, ws("packs/pubpack")), { currentVersion: 2, updatedAt: serverTimestamp() });
      return batch.commit();
    },
    STAFF,
  );
  matrix(
    "publish a draft version without moving the pack (update)",
    (db) =>
      updateDoc(doc(db, ws("packs/pubpack/versions/2")), { status: "published", publishedAt: serverTimestamp(), checksum: "b".repeat(64) }),
    [],
  );
  matrix("delete a draft version", (db) => deleteDoc(doc(db, ws("packs/pubpack/versions/2"))), STAFF);
  matrix("list a pack's versions", (db) => getDocs(collection(db, ws("packs/pubpack/versions"))), STAFF);
  matrix("delete a published version", (db) => deleteDoc(doc(db, ws("packs/pubpack/versions/1"))), []);
  matrix("delete a retired version", (db) => deleteDoc(doc(db, ws("packs/retpack/versions/1"))), []);
  matrix(
    "retire a published version that is not current (update)",
    (db) => updateDoc(doc(db, ws("packs/retpack/versions/2")), { status: "retired", retiredAt: serverTimestamp() }),
    ADMINS,
  );
  matrix(
    "retire the pack's current version (update)",
    (db) => updateDoc(doc(db, ws("packs/retpack/versions/3")), { status: "retired", retiredAt: serverTimestamp() }),
    [],
  );
  matrix("un-retire a version (update)", (db) => updateDoc(doc(db, ws("packs/retpack/versions/1")), { status: "published" }), []);
  matrix("read a retired version", (db) => getDoc(doc(db, ws("packs/retpack/versions/1"))), STAFF);
});

describe("workspaces/{wid}/packs/{pid}/versions/{v}/chunks/{c}", () => {
  matrix("read a chunk of a published version", (db) => getDoc(doc(db, ws("packs/pubpack/versions/1/chunks/concepts-0"))), MEMBERS);
  matrix(
    "read a chunk of a published version of an assigned pack",
    (db) => getDoc(doc(db, ws("packs/asgpack/versions/1/chunks/concepts-0"))),
    [...STAFF, "learner"],
  );
  matrix("read a chunk of a draft version", (db) => getDoc(doc(db, ws("packs/pubpack/versions/2/chunks/concepts-0"))), STAFF);
  matrix("list the chunks of a published version", (db) => getDocs(collection(db, ws("packs/pubpack/versions/1/chunks"))), MEMBERS);
  matrix(
    "add a chunk to a draft version",
    (db) => setDoc(doc(db, ws("packs/pubpack/versions/2/chunks/questions-0")), chunkData(100, { type: "questions" })),
    STAFF,
  );
  matrix(
    "add a chunk to a published version",
    (db) => setDoc(doc(db, ws("packs/pubpack/versions/1/chunks/questions-0")), chunkData(100, { type: "questions" })),
    [],
  );
  matrix(
    "edit a chunk of a draft version (update)",
    (db) => updateDoc(doc(db, ws("packs/pubpack/versions/2/chunks/concepts-0")), { index: 1 }),
    STAFF,
  );
  matrix(
    "overwrite a draft chunk and reset its creation time",
    (db) => setDoc(doc(db, ws("packs/pubpack/versions/2/chunks/concepts-0")), chunkData(20)),
    [],
  );
  matrix(
    "edit a chunk of a published version (update)",
    (db) => updateDoc(doc(db, ws("packs/pubpack/versions/1/chunks/concepts-0")), { index: 1 }),
    [],
  );
  matrix("delete a chunk of a draft version", (db) => deleteDoc(doc(db, ws("packs/pubpack/versions/2/chunks/concepts-0"))), STAFF);
  matrix("delete a chunk of a published version", (db) => deleteDoc(doc(db, ws("packs/pubpack/versions/1/chunks/concepts-0"))), []);
  matrix("delete a chunk of a retired version", (db) => deleteDoc(doc(db, ws("packs/retpack/versions/1/chunks/concepts-0"))), ADMINS);
  matrix("read a chunk of a retired version", (db) => getDoc(doc(db, ws("packs/retpack/versions/1/chunks/concepts-0"))), STAFF);
});

describe("workspaces/{wid}/assignments/{aid}", () => {
  matrix("read an assignment for batch b1", (db) => getDoc(doc(db, ws("assignments/a1"))), [...STAFF, "learner"]);
  matrix("read an assignment for batch b2", (db) => getDoc(doc(db, ws("assignments/a2"))), [...STAFF, "learner2"]);
  matrix("list every assignment", (db) => getDocs(collection(db, ws("assignments"))), STAFF);
  matrix(
    "create an assignment of a published version",
    (db, uid) => setDoc(doc(db, ws("assignments/a3")), assignmentData({ createdBy: uid })),
    STAFF,
  );
  matrix(
    "assign a draft version",
    (db, uid) => setDoc(doc(db, ws("assignments/a3")), assignmentData({ createdBy: uid, packId: "drfpack" })),
    [],
  );
  matrix("change the due date (update)", (db) => updateDoc(doc(db, ws("assignments/a1")), { dueAt: Timestamp.fromMillis(Date.now() + 86400000) }), STAFF);
  matrix("aim an assignment at a batch its pack is not shared with (update)", (db) => updateDoc(doc(db, ws("assignments/a1")), { batchIds: ["b1", "b2"] }), []);
  matrix("aim a published pack's assignment at another batch (update)", (db) => updateDoc(doc(db, ws("assignments/a2")), { batchIds: ["b1", "b2"] }), STAFF);
  matrix("delete an assignment", (db) => deleteDoc(doc(db, ws("assignments/a1"))), STAFF);
});

describe("workspaces/{wid}/progress/{uid_pid}", () => {
  matrix("read a learner's summary", (db) => getDoc(doc(db, ws("progress/lena_pubpack"))), [...STAFF, "learner"]);
  matrix("list every summary of a pack", (db) => getDocs(query(collection(db, ws("progress")), where("packId", "==", "pubpack"))), STAFF);
  matrix(
    "list your own summaries",
    (db, uid) => getDocs(query(collection(db, ws("progress")), where("uid", "==", uid || "nobody"))),
    MEMBERS,
  );
  matrix(
    "write your own summary (create)",
    (db, uid) => setDoc(doc(db, ws(`progress/${uid}_pubpack`)), progressData(uid, "pubpack")),
    MEMBERS,
  );
  matrix(
    "write lena's summary (update)",
    (db, uid) => updateDoc(doc(db, ws("progress/lena_pubpack")), { counts: { answered: 99 }, updatedAt: serverTimestamp() }),
    ["learner"],
  );
  matrix(
    "write liam's summary (create)",
    (db) => setDoc(doc(db, ws("progress/liam_pubpack")), progressData("liam", "pubpack")),
    ["learner2"],
  );
  matrix("delete lena's summary", (db) => deleteDoc(doc(db, ws("progress/lena_pubpack"))), ["learner", ...ADMINS]);
});

const user = (path: string) => `users/lena/${path}`;
const ONLY_LENA: Actor[] = ["learner"];

describe("users/{uid} (profile, devices, events, state, notes, usage): only the user", () => {
  matrix("read the profile", (db) => getDoc(doc(db, "users/lena")), ONLY_LENA);
  matrix("update the profile", (db) => updateDoc(doc(db, "users/lena"), { displayName: "Lena K", updatedAt: serverTimestamp() }), ONLY_LENA);
  matrix("delete the profile", (db) => deleteDoc(doc(db, "users/lena")), ONLY_LENA);
  matrix("create your own profile (lena already has one, so hers is a refused update)", (db, uid) => setDoc(doc(db, `users/${uid}`), profileData()), ["owner", "admin", "teacher", "learner2", "other", "guest"]);
  matrix("read a device", (db) => getDoc(doc(db, user("devices/d1"))), ONLY_LENA);
  matrix("register a device", (db) => setDoc(doc(db, user("devices/d2")), deviceData()), ONLY_LENA);
  matrix("update a device", (db) => updateDoc(doc(db, user("devices/d1")), { lastSeen: serverTimestamp() }), ONLY_LENA);
  matrix("list the devices", (db) => getDocs(collection(db, user("devices"))), ONLY_LENA);
  matrix("delete a device", (db) => deleteDoc(doc(db, user("devices/d1"))), ONLY_LENA);
  matrix("read an event batch", (db) => getDoc(doc(db, user("events/session-0001"))), ONLY_LENA);
  matrix("list the event batches", (db) => getDocs(collection(db, user("events"))), ONLY_LENA);
  matrix("append a new event batch", (db) => setDoc(doc(db, user("events/session-0002")), eventsData()), ONLY_LENA);
  matrix("rewrite an event batch (update)", (db) => updateDoc(doc(db, user("events/session-0001")), { deviceId: "d9" }), []);
  matrix("delete an event batch", (db) => deleteDoc(doc(db, user("events/session-0001"))), []);
  matrix("read a state snapshot", (db) => getDoc(doc(db, user(`state/${W}~pubpack`))), ONLY_LENA);
  matrix("list the state snapshots", (db) => getDocs(collection(db, user("state"))), ONLY_LENA);
  matrix("create a state snapshot", (db) => setDoc(doc(db, user(`state/${W}~asgpack`)), stateData({ packId: "asgpack" })), ONLY_LENA);
  matrix("update a state snapshot", (db) => updateDoc(doc(db, user(`state/${W}~pubpack`)), { cursor: "9", updatedAt: serverTimestamp() }), ONLY_LENA);
  matrix("delete a state snapshot", (db) => deleteDoc(doc(db, user(`state/${W}~pubpack`))), ONLY_LENA);
  matrix("read a private note", (db) => getDoc(doc(db, user("notes/n1"))), ONLY_LENA);
  matrix("write a private note (create)", (db) => setDoc(doc(db, user("notes/n2")), noteData()), ONLY_LENA);
  matrix("list the private notes", (db) => getDocs(collection(db, user("notes"))), ONLY_LENA);
  matrix("collection-group query over every user's notes", (db) => getDocs(collectionGroup(db, "notes")), []);
  matrix("edit a private note", (db) => updateDoc(doc(db, user("notes/n1")), { body: "edited", updatedAt: serverTimestamp() }), ONLY_LENA);
  matrix("delete a private note", (db) => deleteDoc(doc(db, user("notes/n1"))), ONLY_LENA);
  matrix("read usage counters", (db) => getDoc(doc(db, user("usage/20261120"))), ONLY_LENA);
  matrix("list usage counters", (db) => getDocs(collection(db, user("usage"))), ONLY_LENA);
  matrix("create usage counters", (db) => setDoc(doc(db, user("usage/20261121")), usageData()), ONLY_LENA);
  matrix("update usage counters", (db) => updateDoc(doc(db, user("usage/20261120")), { cloudCalls: 2, updatedAt: serverTimestamp() }), ONLY_LENA);
  matrix("delete usage counters", (db) => deleteDoc(doc(db, user("usage/20261120"))), ONLY_LENA);
});

describe("shares/{token}", () => {
  matrix("get a share by its token", (db) => getDoc(doc(db, `shares/${SHARE}`)), SIGNED_IN);
  matrix("list all shares", (db) => getDocs(collection(db, "shares")), []);
  matrix("list a workspace's shares", (db) => getDocs(query(collection(db, "shares"), where("wid", "==", W))), ADMINS);
  matrix("create a share of a published version", (db, uid) => setDoc(doc(db, `shares/${SHARE_NEW}`), shareData({ createdBy: uid })), STAFF);
  matrix("create a share of a draft version", (db, uid) => setDoc(doc(db, `shares/${SHARE_NEW}`), shareData({ createdBy: uid, pid: "drfpack" })), []);
  matrix("edit a share (update)", (db) => updateDoc(doc(db, `shares/${SHARE}`), { version: 2 }), []);
  matrix("revoke a share (delete)", (db) => deleteDoc(doc(db, `shares/${SHARE}`)), STAFF);
});

describe("collection-group query: my workspaces", () => {
  matrix(
    "query members where uid is yours",
    (db, uid) => getDocs(query(collectionGroup(db, "members"), where("uid", "==", uid || "nobody"))),
    SIGNED_IN.concat(["guest"]),
  );
  matrix("query members where uid is lena's", (db) => getDocs(query(collectionGroup(db, "members"), where("uid", "==", "lena"))), ["learner"]);
  matrix("query every member of every workspace", (db) => getDocs(collectionGroup(db, "members")), []);
});

describe("tests and submissions (documents with no content: who may even ask)", () => {
  matrix("read a test", (db) => getDoc(doc(db, ws("tests/t1"))), ["owner", "admin", "teacher"]);
  matrix("create a test with the wrong shape", (db) => setDoc(doc(db, ws("tests/t1")), { title: "x" }), []);
  matrix("read a submission", (db) => getDoc(doc(db, ws("tests/t1/submissions/lena"))), ["owner", "admin", "teacher", "learner"]);
  matrix("write a submission with the wrong shape", (db) => setDoc(doc(db, ws("tests/t1/submissions/lena")), { answers: {} }), []);
});

describe("collections with no rules yet are denied to everyone", () => {
  // Nothing is stored at this key in the seed, so a member's read is a clean "not found"; non-members are refused.
  matrix("read per-user usage that is not there yet", (db) => getDoc(doc(db, ws("usageByUser/lena_202611"))), MEMBERS);
  matrix("write per-user usage", (db) => setDoc(doc(db, ws("usageByUser/lena_202611")), { cloudCalls: 1 }), []);
  matrix("read the top-level collection of workspaces", (db) => getDocs(collection(db, "workspaces")), []);
  matrix("read an undefined collection", (db) => getDoc(doc(db, "mystery/doc")), []);
});
