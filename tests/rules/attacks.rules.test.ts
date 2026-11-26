import { describe, expect, it } from "vitest";
import {
  Bytes,
  collection,
  deleteDoc,
  deleteField,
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
  CHUNK_MAX,
  HEX,
  INV_ADMIN,
  INV_B1,
  INV_EXPIRED,
  INV_FULL,
  INV_LEARNER,
  INV_NEW,
  INV_OFF,
  INV_TEACHER,
  SHARE,
  SHARE_NEW,
  W,
  X,
  assertFails,
  assertSucceeds,
  assignmentData,
  batchData,
  chunkData,
  dbFor,
  dbOf,
  deviceData,
  eventsData,
  future,
  inviteData,
  memberData,
  noteData,
  packData,
  past,
  profileData,
  progressData,
  seedMember,
  shareData,
  snapshotData,
  sourceData,
  stateData,
  useRulesEnvironment,
  usageData,
  versionData,
  wsData,
} from "./harness";

/** Attack cases and end-to-end flows, on top of the matrix. */
useRulesEnvironment("demo-learning-os-attacks");

const ws = (path: string) => `workspaces/${W}/${path}`;
const lena = () => dbFor("learner");
const tessa = () => dbFor("teacher");
const adam = () => dbFor("admin");
const olive = () => dbFor("owner");
const otto = () => dbFor("other");

/** Join workspace W with an invite as `uid`; `over` lets a test bend the membership or the use count. */
function join(uid: string, code: string, opts: { member?: Record<string, unknown>; uses?: number | null } = {}) {
  const db = dbOf(uid);
  const batch = writeBatch(db);
  batch.set(doc(db, ws(`members/${uid}`)), memberData("learner", { uid, inviteCode: code, ...opts.member }));
  if (opts.uses !== null) batch.update(doc(db, ws(`invites/${code}`)), { uses: opts.uses ?? 1 });
  return batch.commit();
}

describe("creating a group workspace", () => {
  const create = (uid: string, id: string, workspace: Record<string, unknown>, member: Record<string, unknown>, who = uid) => {
    const db = dbOf(who);
    const batch = writeBatch(db);
    batch.set(doc(db, "workspaces", id), workspace);
    batch.set(doc(db, "workspaces", id, "members", uid), member);
    return batch.commit();
  };
  const id = "FreshGroupWorkspace01";

  it("makes the creator the Owner in one batch, and they can then use it", async () => {
    await assertSucceeds(create("carol", id, wsData({ ownerUid: "carol" }), memberData("owner", { uid: "carol" })));
    await assertSucceeds(getDoc(doc(dbOf("carol"), "workspaces", id)));
    await assertSucceeds(setDoc(doc(dbOf("carol"), "workspaces", id, "batches", "b1"), batchData({ createdBy: "carol" })));
    await assertSucceeds(create("dan", "FreshOrgWorkspace0001", wsData({ ownerUid: "dan", type: "org" }), memberData("owner", { uid: "dan" })));
  });

  it("refuses a guest", async () => {
    const guest = dbFor("guest");
    const batch = writeBatch(guest);
    batch.set(doc(guest, "workspaces", id), wsData({ ownerUid: "gus" }));
    batch.set(doc(guest, "workspaces", id, "members", "gus"), memberData("owner", { uid: "gus" }));
    await assertFails(batch.commit());
  });

  it("ownership hijack: refuses a workspace owned by someone else, or an owner membership for someone else", async () => {
    await assertFails(create("carol", id, wsData({ ownerUid: "olive" }), memberData("owner", { uid: "carol" })));
    await assertFails(create("carol", id, wsData({ ownerUid: "carol" }), memberData("owner", { uid: "carol" }), "otto"));
    await assertFails(create("carol", id, wsData({ ownerUid: "carol" }), memberData("admin", { uid: "carol" })));
  });

  it("refuses to take over an existing workspace by writing a new owner membership", async () => {
    await assertFails(setDoc(doc(otto(), ws("members/otto")), memberData("owner", { uid: "otto" })));
    const batch = writeBatch(otto());
    batch.update(doc(otto(), "workspaces", W), { ownerUid: "otto" });
    batch.set(doc(otto(), ws("members/otto")), memberData("owner", { uid: "otto" }));
    await assertFails(batch.commit());
  });

  it("refuses ids that could squat on a personal workspace, short ids, and a mismatched type", async () => {
    await assertFails(create("carol", "p_victim12345678901234", wsData({ ownerUid: "carol" }), memberData("owner", { uid: "carol" })));
    await assertFails(create("carol", "p_carol", wsData({ ownerUid: "carol" }), memberData("owner", { uid: "carol" })));
    await assertFails(create("carol", "short", wsData({ ownerUid: "carol" }), memberData("owner", { uid: "carol" })));
    await assertFails(create("carol", id, wsData({ ownerUid: "carol", type: "personal" }), memberData("owner", { uid: "carol" })));
  });

  it("refuses a workspace that is created already closed", async () => {
    await assertFails(create("carol", id, wsData({ ownerUid: "carol", closedAt: serverTimestamp() }), memberData("owner", { uid: "carol" })));
  });

  it("refuses forged time, a paid plan, extra fields, bad policy and oversize names", async () => {
    const owner = memberData("owner", { uid: "carol" });
    await assertFails(create("carol", id, wsData({ ownerUid: "carol", createdAt: past() }), owner));
    await assertFails(create("carol", id, wsData({ ownerUid: "carol" }), memberData("owner", { uid: "carol", joinedAt: past() })));
    await assertFails(create("carol", id, wsData({ ownerUid: "carol", plan: "org" }), owner));
    await assertFails(create("carol", id, wsData({ ownerUid: "carol", extra: 1 }), owner));
    await assertFails(create("carol", id, wsData({ ownerUid: "carol", name: "x".repeat(81) }), owner));
    await assertFails(create("carol", id, wsData({ ownerUid: "carol", policy: { allowLinkSharing: "yes", deviceOnly: false } }), owner));
    await assertFails(create("carol", id, wsData({ ownerUid: "carol", policy: { allowLinkSharing: true } }), owner));
    await assertFails(create("carol", id, wsData({ ownerUid: "carol" }), memberData("owner", { uid: "carol", batchIds: ["b1"] })));
    await assertFails(create("carol", id, wsData({ ownerUid: "carol" }), memberData("owner", { uid: "someone-else" })));
    await assertFails(create("carol", id, wsData({ ownerUid: "carol" }), memberData("owner", { uid: "carol", extra: true })));
  });
});

describe("managing the workspace", () => {
  it("keeps type, plan, creation time and owner fixed under a settings update", async () => {
    for (const change of [{ type: "org" }, { plan: "org" }, { createdAt: serverTimestamp() }, { ownerUid: "adam" }, { extra: 1 }, { name: "" }]) {
      await assertFails(updateDoc(doc(adam(), "workspaces", W), change));
      await assertFails(updateDoc(doc(olive(), "workspaces", W), change));
    }
    await assertSucceeds(updateDoc(doc(adam(), "workspaces", W), { name: "Renamed" }));
  });

  it("other roles cannot change settings, and nobody can delete or close it except the Owner", async () => {
    for (const db of [tessa(), lena(), otto(), dbFor("guest"), dbFor("anon")]) {
      await assertFails(updateDoc(doc(db, "workspaces", W), { name: "Hijacked" }));
      await assertFails(updateDoc(doc(db, "workspaces", W), { closedAt: serverTimestamp() }));
    }
    for (const db of [olive(), adam(), tessa(), lena(), otto(), dbFor("guest"), dbFor("anon")]) {
      await assertFails(deleteDoc(doc(db, "workspaces", W)));
    }
    await assertFails(updateDoc(doc(adam(), "workspaces", W), { closedAt: serverTimestamp() }));
  });

  it("transfers ownership from the Owner to an Admin, in one batch", async () => {
    const batch = writeBatch(olive());
    batch.update(doc(olive(), "workspaces", W), { ownerUid: "adam" });
    batch.update(doc(olive(), ws("members/adam")), { role: "owner" });
    batch.update(doc(olive(), ws("members/olive")), { role: "admin" });
    await assertSucceeds(batch.commit());
    // The old owner is now an Admin and can no longer close the workspace; the new Owner can.
    await assertFails(updateDoc(doc(olive(), "workspaces", W), { closedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(adam(), "workspaces", W), { closedAt: serverTimestamp() }));
  });

  it("refuses incomplete or unauthorised transfers", async () => {
    // Admin tries to take ownership.
    const take = writeBatch(adam());
    take.update(doc(adam(), "workspaces", W), { ownerUid: "adam" });
    take.update(doc(adam(), ws("members/adam")), { role: "owner" });
    take.update(doc(adam(), ws("members/olive")), { role: "admin" });
    await assertFails(take.commit());
    // The owner field alone, with no membership changes.
    await assertFails(updateDoc(doc(olive(), "workspaces", W), { ownerUid: "adam" }));
    // Two owners: the old owner is not demoted.
    const two = writeBatch(olive());
    two.update(doc(olive(), "workspaces", W), { ownerUid: "adam" });
    two.update(doc(olive(), ws("members/adam")), { role: "owner" });
    await assertFails(two.commit());
    // To a Teacher (must be an Admin first) and to a non-member.
    const toTeacher = writeBatch(olive());
    toTeacher.update(doc(olive(), "workspaces", W), { ownerUid: "tessa" });
    toTeacher.update(doc(olive(), ws("members/tessa")), { role: "owner" });
    toTeacher.update(doc(olive(), ws("members/olive")), { role: "admin" });
    await assertFails(toTeacher.commit());
    await assertFails(updateDoc(doc(olive(), "workspaces", W), { ownerUid: "nobody" }));
    // Membership halves alone.
    await assertFails(updateDoc(doc(olive(), ws("members/olive")), { role: "admin" }));
    await assertFails(updateDoc(doc(olive(), ws("members/adam")), { role: "owner" }));
  });

  it("closing a workspace is final: nobody is a member any more, nothing can be joined, and the id cannot be taken over", async () => {
    await assertSucceeds(updateDoc(doc(olive(), "workspaces", W), { closedAt: serverTimestamp() }));
    // Everyone, including the old Owner and staff, loses access at once.
    for (const db of [olive(), adam(), tessa(), lena()]) {
      await assertFails(getDoc(doc(db, "workspaces", W)));
      await assertFails(getDoc(doc(db, ws("packs/pubpack"))));
      await assertFails(getDoc(doc(db, ws("progress/lena_pubpack"))));
      await assertFails(setDoc(doc(db, ws("packs/after")), packData({ createdBy: "x" })));
    }
    await assertFails(updateDoc(doc(olive(), "workspaces", W), { name: "Reopened" }));
    await assertFails(updateDoc(doc(olive(), "workspaces", W), { closedAt: deleteField() }));
    // Leftover invites no longer admit anyone, and shares stop resolving.
    await assertFails(join("otto", INV_LEARNER));
    await assertFails(getDoc(doc(otto(), `shares/${SHARE}`)));
    // A stranger (or a former member) cannot re-create the id as Owner.
    const takeover = writeBatch(dbOf("mallory"));
    takeover.set(doc(dbOf("mallory"), "workspaces", W), wsData({ ownerUid: "mallory" }));
    takeover.set(doc(dbOf("mallory"), ws("members/mallory")), memberData("owner", { uid: "mallory" }));
    await assertFails(takeover.commit());
    const takeover2 = writeBatch(olive());
    takeover2.set(doc(olive(), "workspaces", W), wsData({ ownerUid: "olive" }));
    takeover2.set(doc(olive(), ws("members/olive")), memberData("owner", { uid: "olive" }));
    await assertFails(takeover2.commit());
  });

  it("only a group or organisation workspace can be closed, never a personal one", async () => {
    const personal = writeBatch(dbOf("pat"));
    personal.set(doc(dbOf("pat"), "workspaces", "p_pat"), wsData({ ownerUid: "pat", type: "personal", name: "Personal" }));
    personal.set(doc(dbOf("pat"), "workspaces", "p_pat", "members", "pat"), memberData("owner"));
    await assertSucceeds(personal.commit());
    await assertFails(updateDoc(doc(dbOf("pat"), "workspaces", "p_pat"), { closedAt: serverTimestamp() }));
    await assertFails(deleteDoc(doc(dbOf("pat"), "workspaces", "p_pat")));
    await assertFails(deleteDoc(doc(dbOf("pat"), "workspaces", "p_pat", "members", "pat")));
    // A forged close time and extra changes are refused too.
    await assertFails(updateDoc(doc(olive(), "workspaces", W), { closedAt: past() }));
    await assertFails(updateDoc(doc(olive(), "workspaces", W), { closedAt: serverTimestamp(), name: "x" }));
  });

  it("the Owner can clear progress summaries before closing, and the owner's own membership is never deletable", async () => {
    await assertSucceeds(deleteDoc(doc(olive(), ws("progress/lena_pubpack"))));
    await assertFails(deleteDoc(doc(olive(), ws("members/olive"))));
  });
});

describe("joining with an invite", () => {
  it("gives exactly the invite's role and batches, and counts the use", async () => {
    await assertSucceeds(join("otto", INV_LEARNER));
    const member = await getDoc(doc(otto(), ws("members/otto")));
    expect(member.data()).toMatchObject({ role: "learner", batchIds: [], inviteCode: INV_LEARNER, uid: "otto" });
    const invite = await getDoc(doc(olive(), ws(`invites/${INV_LEARNER}`)));
    expect(invite.data()?.uses).toBe(1);
    // The new member can read the workspace but is not staff.
    await assertSucceeds(getDoc(doc(otto(), "workspaces", W)));
    await assertFails(getDocs(collection(otto(), ws("members"))));
    await assertFails(getDoc(doc(otto(), ws("sources/s1"))));
  });

  it("gets the invite's batches and role (teacher, admin)", async () => {
    await assertSucceeds(join("pam", INV_B1, { member: { batchIds: ["b1"] } }));
    expect((await getDoc(doc(dbOf("pam"), ws("members/pam")))).data()?.batchIds).toEqual(["b1"]);
    await assertSucceeds(
      (() => {
        const db = dbOf("quinn");
        const batch = writeBatch(db);
        batch.set(doc(db, ws("members/quinn")), memberData("teacher", { uid: "quinn", inviteCode: INV_TEACHER }));
        batch.update(doc(db, ws(`invites/${INV_TEACHER}`)), { uses: 1 });
        return batch.commit();
      })(),
    );
    await assertSucceeds(getDocs(collection(dbOf("quinn"), ws("sources"))));
  });

  it("refuses a different role or different batches than the invite carries", async () => {
    await assertFails(join("otto", INV_LEARNER, { member: { role: "teacher" } }));
    await assertFails(join("otto", INV_LEARNER, { member: { role: "admin" } }));
    await assertFails(join("otto", INV_LEARNER, { member: { role: "owner" } }));
    await assertFails(join("otto", INV_LEARNER, { member: { batchIds: ["b1"] } }));
    await assertFails(join("otto", INV_B1, { member: { batchIds: [] } }));
    await assertFails(join("otto", INV_B1, { member: { batchIds: ["b1", "b2"] } }));
    await assertFails(join("otto", INV_TEACHER, { member: { role: "admin" } }));
  });

  it("refuses an expired, disabled or exhausted invite", async () => {
    await assertFails(join("otto", INV_EXPIRED));
    await assertFails(join("otto", INV_OFF));
    await assertFails(join("otto", INV_FULL, { uses: 2 }));
    await assertFails(join("otto", INV_FULL, { uses: 1 }));
  });

  it("stops being usable once the last use is taken", async () => {
    await env_set_invite(INV_NEW, inviteData({ maxUses: 1, createdBy: "olive" }));
    await assertSucceeds(join("ruth", INV_NEW));
    await assertFails(join("sam", INV_NEW, { uses: 2 }));
    await assertFails(join("sam", INV_NEW, { uses: 1 }));
  });

  it("refuses joining without counting the use, or counting the wrong amount", async () => {
    await assertFails(join("otto", INV_LEARNER, { uses: null }));
    await assertFails(join("otto", INV_LEARNER, { uses: 2 }));
    await assertFails(join("otto", INV_LEARNER, { uses: 0 }));
  });

  it("refuses an invite code that is not the one counted, or one that does not exist", async () => {
    const db = dbOf("otto");
    const batch = writeBatch(db);
    batch.set(doc(db, ws("members/otto")), memberData("learner", { uid: "otto", inviteCode: INV_LEARNER }));
    batch.update(doc(db, ws(`invites/${INV_B1}`)), { uses: 1 });
    await assertFails(batch.commit());
    await assertFails(join("otto", "NoSuchInviteCodeAAAAAAA"));
    await assertFails(join("otto", "short"));
  });

  it("refuses joining as someone else, with forged time, with extra fields, or twice", async () => {
    const db = dbOf("otto");
    const batch = writeBatch(db);
    batch.set(doc(db, ws("members/victim")), memberData("learner", { uid: "victim", inviteCode: INV_LEARNER }));
    batch.update(doc(db, ws(`invites/${INV_LEARNER}`)), { uses: 1 });
    await assertFails(batch.commit());
    await assertFails(join("otto", INV_LEARNER, { member: { uid: "victim" } }));
    await assertFails(join("otto", INV_LEARNER, { member: { joinedAt: past() } }));
    await assertFails(join("otto", INV_LEARNER, { member: { isAdmin: true } }));
    await assertFails(join("otto", INV_LEARNER, { member: { displayName: "x".repeat(81) } }));
    await assertSucceeds(join("otto", INV_LEARNER));
    await assertFails(join("otto", INV_LEARNER, { uses: 2 }));
  });

  it("refuses a guest and a signed-out visitor, and existing members re-joining at a higher role", async () => {
    const guest = dbFor("guest");
    const g = writeBatch(guest);
    g.set(doc(guest, ws("members/gus")), memberData("learner", { uid: "gus", inviteCode: INV_LEARNER }));
    g.update(doc(guest, ws(`invites/${INV_LEARNER}`)), { uses: 1 });
    await assertFails(g.commit());
    await assertFails(getDoc(doc(guest, ws(`invites/${INV_LEARNER}`))));
    await assertFails(getDoc(doc(dbFor("anon"), ws(`invites/${INV_LEARNER}`))));
    // Lena re-joins with the teacher invite to become a teacher.
    const batch = writeBatch(lena());
    batch.set(doc(lena(), ws("members/lena")), memberData("teacher", { uid: "lena", inviteCode: INV_TEACHER }));
    batch.update(doc(lena(), ws(`invites/${INV_TEACHER}`)), { uses: 1 });
    await assertFails(batch.commit());
  });

  it("refuses a joiner changing anything but the use count on an invite", async () => {
    const db = dbOf("otto");
    const batch = writeBatch(db);
    batch.set(doc(db, ws("members/otto")), memberData("learner", { uid: "otto", inviteCode: INV_LEARNER }));
    batch.update(doc(db, ws(`invites/${INV_LEARNER}`)), { uses: 1, maxUses: 1000 });
    await assertFails(batch.commit());
    const b2 = writeBatch(db);
    b2.set(doc(db, ws("members/otto")), memberData("learner", { uid: "otto", inviteCode: INV_LEARNER }));
    b2.update(doc(db, ws(`invites/${INV_LEARNER}`)), { uses: 1, role: "admin" });
    await assertFails(b2.commit());
  });
});

describe("creating invites", () => {
  const create = (db: ReturnType<typeof dbFor>, over: Record<string, unknown>, code = INV_NEW) =>
    setDoc(doc(db, ws(`invites/${code}`)), inviteData(over));

  it("accepts a valid invite and refuses malformed ones", async () => {
    await assertSucceeds(create(olive(), {}));
    await assertFails(create(olive(), { createdAt: past() }));
    await assertFails(create(olive(), { createdBy: "adam" }));
    await assertFails(create(olive(), { uses: 1 }));
    await assertFails(create(olive(), { disabled: true }));
    await assertFails(create(olive(), { maxUses: 0 }));
    await assertFails(create(olive(), { maxUses: 1001 }));
    await assertFails(create(olive(), { expiresAt: past() }));
    await assertFails(create(olive(), { expiresAt: future(91) }));
    await assertFails(create(olive(), { workspaceName: "A different name" }));
    await assertFails(create(olive(), { workspaceName: "x".repeat(81) }));
    await assertFails(create(olive(), { batchIds: Array.from({ length: 21 }, (_, i) => `b${i}`) }));
    await assertFails(create(olive(), { extra: 1 }));
    await assertFails(create(olive(), {}, "short"));
    await assertFails(create(olive(), {}, "has spaces in it......."));
  });

  it("staff invites are single-use, so a code seen on a member document admits no one else", async () => {
    await assertSucceeds(create(olive(), { role: "admin", maxUses: 1 }));
    await assertFails(create(olive(), { role: "admin", maxUses: 2 }));
    await assertFails(create(olive(), { role: "teacher", maxUses: 1000 }));
    await assertSucceeds(create(olive(), { role: "learner", maxUses: 1000 }, "InviteManyUsesAAAAAAAA"));
  });

  it("an Admin cannot see, switch back on or delete an admin invite, and a Teacher cannot read a staff member's invite for reuse", async () => {
    await assertFails(getDocs(collection(adam(), ws("invites"))));
    await assertFails(getDocs(query(collection(adam(), ws("invites")), where("role", "==", "admin"))));
    await assertFails(updateDoc(doc(adam(), ws(`invites/${INV_ADMIN}`)), { disabled: true }));
    await assertFails(deleteDoc(doc(adam(), ws(`invites/${INV_ADMIN}`))));
    await assertSucceeds(getDocs(query(collection(adam(), ws("invites")), where("role", "in", ["teacher", "learner"]))));
    // The Owner's single-use admin invite is spent by the first person; the used code on their member
    // document cannot admit a second one.
    const admin = writeBatch(dbOf("mallory"));
    admin.set(doc(dbOf("mallory"), ws("members/mallory")), memberData("admin", { uid: "mallory", inviteCode: INV_ADMIN }));
    admin.update(doc(dbOf("mallory"), ws(`invites/${INV_ADMIN}`)), { uses: 1 });
    await assertSucceeds(admin.commit());
    const code = (await getDoc(doc(tessa(), ws("members/mallory")))).data()?.inviteCode;
    expect(code).toBe(INV_ADMIN);
    await assertFails(join("eve", code, { member: { role: "admin" } }));
    await assertFails(
      (() => {
        const db = dbOf("eve");
        const batch = writeBatch(db);
        batch.set(doc(db, ws("members/eve")), memberData("admin", { uid: "eve", inviteCode: code }));
        batch.update(doc(db, ws(`invites/${code}`)), { uses: 2 });
        return batch.commit();
      })(),
    );
  });

  it("removing or demoting a Teacher switches off the invites they made", async () => {
    await assertSucceeds(join("pam", INV_B1, { member: { batchIds: ["b1"] } }));
    await assertSucceeds(updateDoc(doc(adam(), ws("members/tessa")), { role: "learner" }));
    await assertFails(join("quinn", INV_B1, { member: { batchIds: ["b1"] }, uses: 2 }));
    await assertSucceeds(updateDoc(doc(olive(), ws("members/tessa")), { role: "teacher" }));
    await assertSucceeds(join("quinn", INV_B1, { member: { batchIds: ["b1"] }, uses: 2 }));
    const removal = writeBatch(adam());
    removal.delete(doc(adam(), ws("members/tessa")));
    removal.set(doc(adam(), ws("removed/tessa")), { removedAt: serverTimestamp() });
    await assertSucceeds(removal.commit());
    await assertFails(join("rita", INV_B1, { member: { batchIds: ["b1"] }, uses: 3 }));
  });

  describe("an invite stops working when its creator loses the authority to issue it", () => {
    const useAdminInvite = (uid: string) => {
      const db = dbOf(uid);
      const batch = writeBatch(db);
      batch.set(doc(db, ws(`members/${uid}`)), memberData("admin", { uid, inviteCode: INV_ADMIN }));
      batch.update(doc(db, ws(`invites/${INV_ADMIN}`)), { uses: 1 });
      return batch.commit();
    };
    const transfer = () => {
      const batch = writeBatch(olive());
      batch.update(doc(olive(), "workspaces", W), { ownerUid: "adam" });
      batch.update(doc(olive(), ws("members/adam")), { role: "owner" });
      batch.update(doc(olive(), ws("members/olive")), { role: "admin" });
      return batch.commit();
    };

    it("an ex-Owner's pending admin invite is dead after the ownership transfer", async () => {
      await assertSucceeds(transfer());
      await assertFails(useAdminInvite("mallory"));
    });

    it("a demoted ex-Owner cannot switch the invite back on, and an Admin cannot either", async () => {
      await assertSucceeds(transfer());
      await assertSucceeds(updateDoc(doc(adam(), ws(`invites/${INV_ADMIN}`)), { disabled: true }));
      await assertSucceeds(updateDoc(doc(adam(), ws("members/olive")), { role: "teacher" }));
      await assertFails(updateDoc(doc(olive(), ws(`invites/${INV_ADMIN}`)), { disabled: false }));
      await assertFails(useAdminInvite("mallory"));
    });

    it("a demoted Admin's teacher invite stops admitting teachers", async () => {
      await assertSucceeds(create(adam(), { createdBy: "adam", role: "teacher", maxUses: 1 }, "InviteByAdminAAAAAAAAA"));
      await assertSucceeds(updateDoc(doc(olive(), ws("members/adam")), { role: "teacher" }));
      const db = dbOf("quinn");
      const batch = writeBatch(db);
      batch.set(doc(db, ws("members/quinn")), memberData("teacher", { uid: "quinn", inviteCode: "InviteByAdminAAAAAAAAA" }));
      batch.update(doc(db, ws("invites/InviteByAdminAAAAAAAAA")), { uses: 1 });
      await assertFails(batch.commit());
    });

    it("a Teacher moved out of a batch can no longer admit learners into it", async () => {
      await assertSucceeds(join("pam", INV_B1, { member: { batchIds: ["b1"] } }));
      await assertSucceeds(updateDoc(doc(adam(), ws("members/tessa")), { batchIds: ["b2"] }));
      await assertFails(join("quinn", INV_B1, { member: { batchIds: ["b1"] }, uses: 2 }));
      await assertSucceeds(updateDoc(doc(adam(), ws("members/tessa")), { batchIds: ["b1", "b2"] }));
      await assertSucceeds(join("quinn", INV_B1, { member: { batchIds: ["b1"] }, uses: 2 }));
    });

    it("a Teacher can switch their own invite off but not back on, and cannot touch staff invites", async () => {
      await assertSucceeds(updateDoc(doc(tessa(), ws(`invites/${INV_B1}`)), { disabled: true }));
      await assertFails(updateDoc(doc(tessa(), ws(`invites/${INV_B1}`)), { disabled: false }));
      await assertSucceeds(updateDoc(doc(adam(), ws(`invites/${INV_B1}`)), { disabled: false }));
      await assertSucceeds(join("pam", INV_B1, { member: { batchIds: ["b1"] } }));
    });

    it("a member who has joined cannot burn further uses of the invite", async () => {
      await assertSucceeds(join("otto", INV_LEARNER));
      await assertFails(updateDoc(doc(otto(), ws(`invites/${INV_LEARNER}`)), { uses: 2 }));
      await assertFails(updateDoc(doc(lena(), ws(`invites/${INV_LEARNER}`)), { uses: 1 }));
    });
  });

  it("a demoted Admin's learner invite for no batch stops admitting people", async () => {
    await assertSucceeds(create(adam(), { createdBy: "adam", role: "learner", maxUses: 50, batchIds: [] }, "InviteNoBatchAdminAAAA"));
    await assertSucceeds(join("pam", "InviteNoBatchAdminAAAA"));
    await assertSucceeds(updateDoc(doc(olive(), ws("members/adam")), { role: "teacher" }));
    await assertFails(join("quinn", "InviteNoBatchAdminAAAA", { uses: 2 }));
  });

  it("a Teacher can only invite learners to their own batches", async () => {
    await assertSucceeds(create(tessa(), { createdBy: "tessa", batchIds: ["b1"] }));
    await assertFails(create(tessa(), { createdBy: "tessa", batchIds: [] }));
    await assertFails(create(tessa(), { createdBy: "tessa", batchIds: ["b1", "b2"] }));
    await assertFails(create(tessa(), { createdBy: "tessa", batchIds: ["b2"] }));
    await assertFails(create(tessa(), { createdBy: "tessa", batchIds: ["b1"], role: "teacher" }));
    await assertFails(create(tessa(), { createdBy: "tessa", batchIds: ["b1"], role: "admin" }));
  });

  it("an Admin cannot mint another Admin or an Owner", async () => {
    await assertSucceeds(create(adam(), { createdBy: "adam", role: "teacher", maxUses: 1 }));
    await assertFails(create(adam(), { createdBy: "adam", role: "teacher", maxUses: 2 }));
    await assertFails(create(adam(), { createdBy: "adam", role: "admin", maxUses: 1 }));
    await assertFails(create(adam(), { createdBy: "adam", role: "owner" }));
    await assertFails(create(lena(), { createdBy: "lena" }));
  });

  it("is refused in a personal workspace", async () => {
    const batch = writeBatch(dbOf("pat"));
    batch.set(doc(dbOf("pat"), "workspaces", "p_pat"), wsData({ ownerUid: "pat", type: "personal", name: "Personal" }));
    batch.set(doc(dbOf("pat"), "workspaces", "p_pat", "members", "pat"), memberData("owner"));
    await batch.commit();
    await assertFails(
      setDoc(doc(dbOf("pat"), "workspaces", "p_pat", "invites", INV_NEW), inviteData({ createdBy: "pat", workspaceName: "Personal" })),
    );
  });

  it("can be switched off and on by managers, but not re-aimed", async () => {
    await assertSucceeds(updateDoc(doc(adam(), ws(`invites/${INV_LEARNER}`)), { disabled: true }));
    await assertFails(join("otto", INV_LEARNER));
    await assertSucceeds(updateDoc(doc(adam(), ws(`invites/${INV_LEARNER}`)), { disabled: false }));
    await assertSucceeds(join("otto", INV_LEARNER));
    await assertFails(updateDoc(doc(tessa(), ws(`invites/${INV_TEACHER}`)), { disabled: true }));
    await assertFails(updateDoc(doc(olive(), ws(`invites/${INV_LEARNER}`)), { expiresAt: future(80) }));
    await assertFails(updateDoc(doc(olive(), ws(`invites/${INV_LEARNER}`)), { createdBy: "adam", disabled: true }));
  });
});

describe("roles", () => {
  it("nobody can raise or change their own role, or their own batches", async () => {
    await assertFails(updateDoc(doc(lena(), ws("members/lena")), { role: "admin" }));
    await assertFails(updateDoc(doc(lena(), ws("members/lena")), { role: "teacher" }));
    await assertFails(updateDoc(doc(lena(), ws("members/lena")), { batchIds: ["b1", "b2"] }));
    await assertFails(updateDoc(doc(tessa(), ws("members/tessa")), { role: "admin" }));
    await assertFails(updateDoc(doc(tessa(), ws("members/tessa")), { batchIds: ["b1", "b2"] }));
    await assertFails(updateDoc(doc(adam(), ws("members/adam")), { role: "owner" }));
    await assertFails(updateDoc(doc(adam(), ws("members/adam")), { batchIds: ["b9"] }));
    await assertFails(updateDoc(doc(olive(), ws("members/olive")), { role: "admin" }));
  });

  it("a member can set only their own display name, within limits", async () => {
    await assertSucceeds(updateDoc(doc(lena(), ws("members/lena")), { displayName: "Lena K" }));
    await assertFails(updateDoc(doc(lena(), ws("members/lena")), { displayName: "" }));
    await assertFails(updateDoc(doc(lena(), ws("members/lena")), { displayName: "x".repeat(81) }));
    await assertFails(updateDoc(doc(lena(), ws("members/lena")), { displayName: "Lena", role: "admin" }));
    await assertFails(updateDoc(doc(lena(), ws("members/lena")), { joinedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(lena(), ws("members/lena")), { uid: "olive" }));
    await assertFails(updateDoc(doc(lena(), ws("members/liam")), { displayName: "Not Liam" }));
  });

  it("owners and admins manage lower roles, within the hierarchy", async () => {
    await assertSucceeds(updateDoc(doc(adam(), ws("members/lena")), { role: "teacher", batchIds: ["b1", "b2"] }));
    await assertSucceeds(updateDoc(doc(adam(), ws("members/tessa")), { role: "learner" }));
    await assertFails(updateDoc(doc(adam(), ws("members/lena")), { role: "admin" }));
    await assertFails(updateDoc(doc(adam(), ws("members/olive")), { role: "learner" }));
    await assertSucceeds(updateDoc(doc(olive(), ws("members/lena")), { role: "admin" }));
    await assertSucceeds(updateDoc(doc(olive(), ws("members/adam")), { role: "teacher" }));
    await assertFails(updateDoc(doc(olive(), ws("members/lena")), { role: "owner" }));
    await assertFails(updateDoc(doc(olive(), ws("members/lena")), { role: "superuser" }));
    await assertFails(updateDoc(doc(olive(), ws("members/lena")), { joinedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(olive(), ws("members/lena")), { inviteCode: INV_ADMIN }));
    await assertFails(updateDoc(doc(olive(), ws("members/lena")), { extra: 1 }));
    await assertFails(updateDoc(doc(olive(), ws("members/lena")), { batchIds: Array.from({ length: 21 }, (_, i) => `b${i}`) }));
  });

  it("a removed member loses access immediately", async () => {
    await assertSucceeds(getDoc(doc(lena(), ws("packs/pubpack"))));
    const removal = writeBatch(adam());
    removal.delete(doc(adam(), ws("members/lena")));
    removal.set(doc(adam(), ws("removed/lena")), { removedAt: serverTimestamp() });
    await assertSucceeds(removal.commit());
    await assertFails(getDoc(doc(lena(), ws("packs/pubpack"))));
    await assertFails(getDoc(doc(lena(), "workspaces", W)));
  });

  it("a Teacher cannot change anyone's role", async () => {
    await assertFails(updateDoc(doc(tessa(), ws("members/lena")), { role: "teacher" }));
    await assertFails(updateDoc(doc(tessa(), ws("members/lena")), { batchIds: [] }));
    await assertFails(deleteDoc(doc(tessa(), ws("members/lena"))));
  });
});

describe("packs, immutable versions and chunks", () => {
  it("builds a pack: draft pack, draft version, chunks, publish, then point the pack at it", async () => {
    const batch = writeBatch(tessa());
    batch.set(doc(tessa(), ws("packs/newpack")), packData({ createdBy: "tessa" }));
    batch.set(doc(tessa(), ws("packs/newpack/versions/1")), versionData(1, { createdBy: "tessa" }));
    await assertSucceeds(batch.commit());
    await assertSucceeds(setDoc(doc(tessa(), ws("packs/newpack/versions/1/chunks/concepts-0")), chunkData(500)));
    await assertSucceeds(setDoc(doc(tessa(), ws("packs/newpack/versions/1/chunks/audio-0")), chunkData(500, { type: "audio" })));
    // Not visible to learners while it is a draft.
    await assertFails(getDoc(doc(lena(), ws("packs/newpack"))));
    await assertFails(getDoc(doc(lena(), ws("packs/newpack/versions/1"))));
    const publish = writeBatch(tessa());
    publish.update(doc(tessa(), ws("packs/newpack/versions/1")), { status: "published", publishedAt: serverTimestamp(), checksum: HEX });
    publish.update(doc(tessa(), ws("packs/newpack")), { currentVersion: 1, visibility: "published", updatedAt: serverTimestamp() });
    await assertSucceeds(publish.commit());
    await assertSucceeds(getDoc(doc(lena(), ws("packs/newpack"))));
    await assertSucceeds(getDoc(doc(lena(), ws("packs/newpack/versions/1/chunks/concepts-0"))));
  });

  it("a Teacher cannot delete a published pack by flipping it back to draft first", async () => {
    await assertFails(deleteDoc(doc(tessa(), ws("packs/pubpack"))));
    await assertSucceeds(updateDoc(doc(tessa(), ws("packs/pubpack")), { visibility: "draft", updatedAt: serverTimestamp() }));
    await assertFails(deleteDoc(doc(tessa(), ws("packs/pubpack"))));
    // A pack that never had a version can be deleted by its Teacher; an Admin can delete any.
    await assertSucceeds(deleteDoc(doc(tessa(), ws("packs/drfpack"))));
    // Nobody deletes a pack that had a published version, so its id cannot be re-created and pointed at the old content.
    await assertFails(deleteDoc(doc(adam(), ws("packs/pubpack"))));
    await assertFails(deleteDoc(doc(olive(), ws("packs/pubpack"))));
  });

  it("archives a pack instead: learners lose it, staff keep it, the id stays taken", async () => {
    await assertSucceeds(updateDoc(doc(tessa(), ws("packs/pubpack")), { visibility: "archived", updatedAt: serverTimestamp() }));
    await assertFails(getDoc(doc(lena(), ws("packs/pubpack"))));
    await assertFails(getDoc(doc(lena(), ws("packs/pubpack/versions/1"))));
    await assertSucceeds(getDoc(doc(tessa(), ws("packs/pubpack"))));
    await assertFails(setDoc(doc(adam(), ws("packs/pubpack")), packData({ createdBy: "adam" }))); // existing id: an update, and not a valid one
  });

  it("publishing must move the pack to that version in the same batch, so a published version never outlives its pack's record", async () => {
    const publish = { status: "published", publishedAt: serverTimestamp(), checksum: HEX };
    await assertFails(updateDoc(doc(tessa(), ws("packs/pubpack/versions/2")), publish));
    // A draft pack with a draft version 1: publishing alone is refused, so the pack can never be deleted afterwards.
    const batch = writeBatch(tessa());
    batch.set(doc(tessa(), ws("packs/np")), packData({ createdBy: "tessa" }));
    batch.set(doc(tessa(), ws("packs/np/versions/1")), versionData(1, { createdBy: "tessa" }));
    await assertSucceeds(batch.commit());
    await assertFails(updateDoc(doc(tessa(), ws("packs/np/versions/1")), publish));
    const both = writeBatch(tessa());
    both.update(doc(tessa(), ws("packs/np/versions/1")), publish);
    both.update(doc(tessa(), ws("packs/np")), { currentVersion: 1, visibility: "published", updatedAt: serverTimestamp() });
    await assertSucceeds(both.commit());
    await assertFails(deleteDoc(doc(tessa(), ws("packs/np"))));
  });

  it("a chunk left behind by a deleted draft version can still be cleaned up", async () => {
    await assertSucceeds(deleteDoc(doc(tessa(), ws("packs/pubpack/versions/2"))));
    await assertSucceeds(deleteDoc(doc(tessa(), ws("packs/pubpack/versions/2/chunks/concepts-0"))));
    // ...and a draft version can be discarded together with its chunks in one batch.
    const discard = writeBatch(tessa());
    discard.delete(doc(tessa(), ws("packs/drfpack/versions/1")));
    discard.delete(doc(tessa(), ws("packs/drfpack/versions/1/chunks/concepts-0")));
    await assertSucceeds(discard.commit());
    await assertFails(deleteDoc(doc(lena(), ws("packs/pubpack/versions/1/chunks/concepts-0")))); // other chunks are still guarded
  });

  it("immutable fields stay fixed on versions, chunks, batches and sources", async () => {
    await assertFails(updateDoc(doc(tessa(), ws("packs/pubpack/versions/2")), { createdAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(tessa(), ws("packs/pubpack/versions/2")), { createdBy: "tessa" }));
    await assertFails(updateDoc(doc(tessa(), ws("packs/pubpack/versions/2/chunks/concepts-0")), { createdAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(tessa(), ws("batches/b1")), { createdAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(tessa(), ws("sources/s1")), { createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(tessa(), ws("sources/s1")), { createdBy: "tessa", updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(tessa(), ws("sources/s1")), { title: "Edited", updatedAt: serverTimestamp() }));
  });

  it("an assignment must target batches the pack is shared with", async () => {
    // asgpack is assigned to b1 only: assigning it to b2 would give b2 an assignment they cannot open.
    await assertFails(setDoc(doc(tessa(), ws("assignments/a9")), assignmentData({ createdBy: "tessa", packId: "asgpack", batchIds: ["b2"] })));
    await assertFails(setDoc(doc(tessa(), ws("assignments/a9")), assignmentData({ createdBy: "tessa", packId: "asgpack", batchIds: ["b1", "b2"] })));
    await assertSucceeds(setDoc(doc(tessa(), ws("assignments/a9")), assignmentData({ createdBy: "tessa", packId: "asgpack", batchIds: ["b1"] })));
    // Sharing the pack with b2 in the same batch makes the assignment valid.
    const batch = writeBatch(tessa());
    batch.update(doc(tessa(), ws("packs/asgpack")), { assignedBatchIds: ["b1", "b2"], updatedAt: serverTimestamp() });
    batch.set(doc(tessa(), ws("assignments/a10")), assignmentData({ createdBy: "tessa", packId: "asgpack", batchIds: ["b2"] }));
    await assertSucceeds(batch.commit());
    await assertSucceeds(getDoc(doc(dbFor("learner2"), ws("packs/asgpack"))));
    // An archived or draft pack cannot be assigned.
    await assertFails(setDoc(doc(tessa(), ws("assignments/a11")), assignmentData({ createdBy: "tessa", packId: "drfpack", batchIds: ["b1"] })));
  });

  it("a chunk cannot be deleted in the same batch that publishes its version", async () => {
    const batch = writeBatch(tessa());
    batch.update(doc(tessa(), ws("packs/pubpack/versions/2")), { status: "published", publishedAt: serverTimestamp(), checksum: HEX });
    batch.update(doc(tessa(), ws("packs/pubpack")), { currentVersion: 2, updatedAt: serverTimestamp() });
    batch.delete(doc(tessa(), ws("packs/pubpack/versions/2/chunks/concepts-0")));
    await assertFails(batch.commit());
    await assertSucceeds(deleteDoc(doc(tessa(), ws("packs/pubpack/versions/2/chunks/concepts-0"))));
  });

  it("a published version number can never be reused: versions are retired, not deleted, and chunks go only after retiring", async () => {
    // Nobody deletes a published version or its chunks.
    for (const db of [olive(), adam(), tessa()]) {
      await assertFails(deleteDoc(doc(db, ws("packs/pubpack/versions/1"))));
      await assertFails(deleteDoc(doc(db, ws("packs/pubpack/versions/1/chunks/concepts-0"))));
    }
    // Retiring: Owner/Admin only, never the pack's current version, only the status fields.
    await assertFails(updateDoc(doc(tessa(), ws("packs/retpack/versions/2")), { status: "retired", retiredAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(adam(), ws("packs/retpack/versions/3")), { status: "retired", retiredAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(adam(), ws("packs/retpack/versions/2")), { status: "retired" }));
    await assertFails(updateDoc(doc(adam(), ws("packs/retpack/versions/2")), { status: "retired", retiredAt: past() }));
    await assertFails(updateDoc(doc(adam(), ws("packs/retpack/versions/2")), { status: "retired", retiredAt: serverTimestamp(), checksum: "b".repeat(64) }));
    await assertFails(deleteDoc(doc(adam(), ws("packs/retpack/versions/2/chunks/concepts-0")))); // still published
    await assertSucceeds(updateDoc(doc(adam(), ws("packs/retpack/versions/2")), { status: "retired", retiredAt: serverTimestamp() }));
    // Chunks of a retired version: Owner/Admin delete them; the version document stays.
    await assertFails(deleteDoc(doc(tessa(), ws("packs/retpack/versions/2/chunks/concepts-0"))));
    await assertSucceeds(deleteDoc(doc(adam(), ws("packs/retpack/versions/2/chunks/concepts-0"))));
    await assertFails(deleteDoc(doc(olive(), ws("packs/retpack/versions/2"))));
    // The number cannot be re-created as a draft, and the retired version cannot be edited or re-published.
    await assertFails(setDoc(doc(tessa(), ws("packs/retpack/versions/2")), versionData(2)));
    await assertFails(updateDoc(doc(tessa(), ws("packs/retpack/versions/2")), { status: "draft" }));
    await assertFails(updateDoc(doc(olive(), ws("packs/retpack/versions/2")), { status: "published" }));
    await assertFails(setDoc(doc(tessa(), ws("packs/retpack/versions/2/chunks/concepts-0")), chunkData(30)));
    // Learners cannot read a retired version.
    await assertFails(getDoc(doc(lena(), ws("packs/retpack/versions/2"))));
    await assertSucceeds(getDoc(doc(lena(), ws("packs/retpack/versions/3"))));
  });

  it("a published version and its chunks cannot be changed or extended, by anyone", async () => {
    for (const db of [olive(), adam(), tessa()]) {
      await assertFails(updateDoc(doc(db, ws("packs/pubpack/versions/1")), { conceptCount: 9 }));
      await assertFails(updateDoc(doc(db, ws("packs/pubpack/versions/1")), { status: "draft" }));
      await assertFails(updateDoc(doc(db, ws("packs/pubpack/versions/1")), { checksum: "b".repeat(64) }));
      await assertFails(setDoc(doc(db, ws("packs/pubpack/versions/1")), versionData(1)));
      await assertFails(updateDoc(doc(db, ws("packs/pubpack/versions/1/chunks/concepts-0")), { bytes: 10 }));
      await assertFails(setDoc(doc(db, ws("packs/pubpack/versions/1/chunks/concepts-0")), chunkData(10)));
      await assertFails(setDoc(doc(db, ws("packs/pubpack/versions/1/chunks/new-chunk")), chunkData(10)));
    }
  });

  it("chunk payloads are bounded at 900 KB and must declare their real size", async () => {
    const path = ws("packs/pubpack/versions/2/chunks/big-0");
    await assertSucceeds(setDoc(doc(tessa(), path), chunkData(CHUNK_MAX)));
    await assertFails(setDoc(doc(tessa(), ws("packs/pubpack/versions/2/chunks/big-1")), chunkData(CHUNK_MAX + 1)));
    await assertFails(setDoc(doc(tessa(), ws("packs/pubpack/versions/2/chunks/big-2")), chunkData(CHUNK_MAX + 1, { bytes: CHUNK_MAX })));
    await assertFails(setDoc(doc(tessa(), ws("packs/pubpack/versions/2/chunks/big-3")), chunkData(10, { bytes: 11 })));
    await assertFails(setDoc(doc(tessa(), ws("packs/pubpack/versions/2/chunks/empty")), chunkData(0)));
  });

  it("refuses malformed chunks: type, index, text payload, checksum, extra fields, forged time", async () => {
    const at = (name: string) => doc(tessa(), ws(`packs/pubpack/versions/2/chunks/${name}`));
    await assertFails(setDoc(at("a1"), chunkData(10, { type: "video" })));
    await assertFails(setDoc(at("a2"), chunkData(10, { index: -1 })));
    await assertFails(setDoc(at("a3"), chunkData(10, { payload: "x".repeat(10) })));
    await assertFails(setDoc(at("a4"), chunkData(10, { payload: { items: [] } })));
    await assertFails(setDoc(at("a5"), chunkData(10, { checksum: "xyz" })));
    await assertFails(setDoc(at("a6"), chunkData(10, { extra: 1 })));
    await assertFails(setDoc(at("a7"), chunkData(10, { createdAt: past() })));
    await assertFails(setDoc(at("Bad Name"), chunkData(10)));
    await assertSucceeds(setDoc(at("ok-1"), chunkData(10, { type: "examples" })));
  });

  it("refuses a chunk for a version that does not exist", async () => {
    await assertFails(setDoc(doc(tessa(), ws("packs/pubpack/versions/9/chunks/concepts-0")), chunkData(10)));
  });

  it("refuses malformed versions: status, publishing fields, version number, extra fields", async () => {
    const at = (v: number) => doc(tessa(), ws(`packs/pubpack/versions/${v}`));
    await assertFails(setDoc(at(5), versionData(5, { status: "published", publishedAt: serverTimestamp(), checksum: HEX })));
    await assertFails(setDoc(at(5), versionData(6)));
    await assertFails(setDoc(at(5), versionData(5, { extra: 1 })));
    await assertFails(setDoc(at(5), versionData(5, { checksum: "nothex" })));
    await assertFails(setDoc(at(5), versionData(5, { createdAt: past() })));
    await assertFails(setDoc(at(5), versionData(5, { createdBy: "olive" })));
    await assertFails(setDoc(at(5), versionData(5, { chunkIds: Array.from({ length: 501 }, (_, i) => `c${i}`) })));
    await assertFails(setDoc(at(5), versionData(5, { schemaVersion: 2 })));
    await assertFails(setDoc(doc(tessa(), ws("packs/pubpack/versions/05")), versionData(5)));
    await assertFails(setDoc(doc(tessa(), ws("packs/pubpack/versions/0")), versionData(0)));
    await assertFails(setDoc(doc(tessa(), ws("packs/nopack/versions/1")), versionData(1)));
    // Publishing without a checksum or with a forged publish time.
    await assertFails(updateDoc(doc(tessa(), ws("packs/pubpack/versions/2")), { status: "published", publishedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(tessa(), ws("packs/pubpack/versions/2")), { status: "published", publishedAt: past(), checksum: HEX }));
    await assertFails(updateDoc(doc(tessa(), ws("packs/pubpack/versions/2")), { version: 3 }));
    await assertFails(updateDoc(doc(tessa(), ws("packs/pubpack/versions/2")), { createdBy: "tessa" }));
  });

  it("moves a pack to a new version only forward and only to a published one", async () => {
    const pack = doc(tessa(), ws("packs/pubpack"));
    await assertFails(updateDoc(pack, { currentVersion: 2, updatedAt: serverTimestamp() })); // v2 is a draft
    await assertFails(updateDoc(pack, { currentVersion: 9, updatedAt: serverTimestamp() })); // no such version
    await assertFails(updateDoc(pack, { currentVersion: 0, updatedAt: serverTimestamp() })); // backwards
    const batch = writeBatch(tessa());
    batch.update(doc(tessa(), ws("packs/pubpack/versions/2")), { status: "published", publishedAt: serverTimestamp(), checksum: HEX });
    batch.update(pack, { currentVersion: 2, updatedAt: serverTimestamp() });
    await assertSucceeds(batch.commit());
    await assertFails(updateDoc(pack, { currentVersion: 1, updatedAt: serverTimestamp() }));
  });

  it("refuses malformed packs: forged owner or time, extra fields, shared without a version, oversize fields", async () => {
    const at = (name: string) => doc(tessa(), ws(`packs/${name}`));
    await assertSucceeds(setDoc(at("fine"), packData({ createdBy: "tessa" })));
    await assertFails(setDoc(at("p1"), packData({ createdBy: "olive" })));
    await assertFails(setDoc(at("p2"), packData({ createdBy: "tessa", createdAt: past() })));
    await assertFails(setDoc(at("p3"), packData({ createdBy: "tessa", updatedAt: past() })));
    await assertFails(setDoc(at("p4"), packData({ createdBy: "tessa", visibility: "published" })));
    await assertFails(setDoc(at("p5"), packData({ createdBy: "tessa", visibility: "published", currentVersion: 1 })));
    await assertFails(setDoc(at("p6"), packData({ createdBy: "tessa", currentVersion: 1 })));
    await assertFails(setDoc(at("p7"), packData({ createdBy: "tessa", extra: "x" })));
    await assertFails(setDoc(at("p8"), packData({ createdBy: "tessa", title: "x".repeat(121) })));
    await assertFails(setDoc(at("p9"), packData({ createdBy: "tessa", title: "" })));
    await assertFails(setDoc(at("p10"), packData({ createdBy: "tessa", language: "e" })));
    await assertFails(setDoc(at("p11"), packData({ createdBy: "tessa", assignedBatchIds: Array.from({ length: 51 }, (_, i) => `b${i}`) })));
    await assertFails(setDoc(at("Bad Id"), packData({ createdBy: "tessa" })));
    await assertFails(updateDoc(at("fine"), { createdBy: "olive", updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(at("fine"), { createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(at("fine"), { title: "edited" })); // updatedAt not refreshed
    await assertFails(updateDoc(at("fine"), { title: "edited", updatedAt: past() }));
    await assertFails(updateDoc(at("fine"), { visibility: "published", updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(at("fine"), { title: "edited", updatedAt: serverTimestamp() }));
  });

  it("refuses malformed assignments: unpublished or missing versions, extra fields, immutable fields", async () => {
    const at = (name: string) => doc(tessa(), ws(`assignments/${name}`));
    await assertSucceeds(setDoc(at("ok"), assignmentData({ createdBy: "tessa" })));
    await assertFails(setDoc(at("n1"), assignmentData({ createdBy: "tessa", packId: "drfpack" })));
    await assertFails(setDoc(at("n2"), assignmentData({ createdBy: "tessa", version: 2 })));
    await assertFails(setDoc(at("n3"), assignmentData({ createdBy: "tessa", version: 9 })));
    await assertFails(setDoc(at("n4"), assignmentData({ createdBy: "tessa", packId: "nopack" })));
    await assertFails(setDoc(at("n5"), assignmentData({ createdBy: "tessa", batchIds: [] })));
    await assertFails(setDoc(at("n6"), assignmentData({ createdBy: "tessa", extra: 1 })));
    await assertFails(setDoc(at("n7"), assignmentData({ createdBy: "olive" })));
    await assertFails(setDoc(at("n8"), assignmentData({ createdBy: "tessa", createdAt: past() })));
    await assertFails(setDoc(at("n9"), assignmentData({ createdBy: "tessa", dueAt: "tomorrow" })));
    await assertSucceeds(setDoc(at("n10"), assignmentData({ createdBy: "tessa", dueAt: future(3) })));
    await assertFails(updateDoc(at("ok"), { packId: "asgpack" }));
    await assertFails(updateDoc(at("ok"), { version: 2 }));
    await assertFails(updateDoc(at("ok"), { createdBy: "olive" }));
    await assertSucceeds(updateDoc(at("ok"), { dueAt: future(5) }));
  });

  it("batches and sources: forged fields, extra fields, oversize", async () => {
    const batchAt = (name: string) => doc(tessa(), ws(`batches/${name}`));
    await assertFails(setDoc(batchAt("c1"), batchData({ createdBy: "olive" })));
    await assertFails(setDoc(batchAt("c2"), batchData({ createdBy: "tessa", createdAt: past() })));
    await assertFails(setDoc(batchAt("c3"), batchData({ createdBy: "tessa", extra: 1 })));
    await assertFails(setDoc(batchAt("c4"), batchData({ createdBy: "tessa", name: "x".repeat(81) })));
    await assertFails(setDoc(batchAt("c5"), batchData({ createdBy: "tessa", courseIds: Array.from({ length: 51 }, (_, i) => `c${i}`) })));
    await assertFails(updateDoc(doc(tessa(), ws("batches/b1")), { createdBy: "tessa" }));
    const sourceAt = (name: string) => doc(tessa(), ws(`sources/${name}`));
    await assertFails(setDoc(sourceAt("s2"), sourceData({ createdBy: "olive" })));
    await assertFails(setDoc(sourceAt("s3"), sourceData({ createdBy: "tessa", kind: "exe" })));
    await assertFails(setDoc(sourceAt("s4"), sourceData({ createdBy: "tessa", title: "x".repeat(201) })));
    await assertFails(setDoc(sourceAt("s5"), sourceData({ createdBy: "tessa", outline: Array.from({ length: 2001 }, () => 1) })));
    await assertFails(setDoc(sourceAt("s6"), sourceData({ createdBy: "tessa", extra: 1 })));
    await assertFails(setDoc(sourceAt("s7"), sourceData({ createdBy: "tessa", updatedAt: past() })));
    await assertFails(setDoc(sourceAt("s8"), sourceData({ createdBy: "tessa", file: "base64..." })));
  });
});

describe("what learners can see", () => {
  it("sees published packs and packs assigned to their batch, and nothing else", async () => {
    await assertSucceeds(getDoc(doc(lena(), ws("packs/pubpack"))));
    await assertSucceeds(getDoc(doc(lena(), ws("packs/asgpack"))));
    await assertFails(getDoc(doc(dbFor("learner2"), ws("packs/asgpack")))); // liam is in b2, not b1
    await assertFails(getDoc(doc(lena(), ws("packs/drfpack"))));
    await assertFails(getDoc(doc(lena(), ws("packs/drfpack/versions/1"))));
    await assertFails(getDoc(doc(lena(), ws("packs/drfpack/versions/1/chunks/concepts-0"))));
    await assertFails(getDoc(doc(lena(), ws("packs/pubpack/versions/2")))); // draft version
    await assertFails(getDoc(doc(lena(), ws("packs/pubpack/versions/2/chunks/concepts-0"))));
    await assertFails(getDoc(doc(dbFor("learner2"), ws("packs/asgpack/versions/1/chunks/concepts-0"))));
  });

  it("cannot see a pack of another workspace they are not in", async () => {
    await assertFails(getDoc(doc(otto(), ws("packs/pubpack"))));
    await assertFails(getDoc(doc(otto(), ws("packs/pubpack/versions/1/chunks/concepts-0"))));
    await assertFails(getDocs(collection(otto(), ws("packs"))));
    await assertFails(getDoc(doc(otto(), ws("progress/lena_pubpack"))));
  });

  it("a Teacher of one workspace cannot reach another (cross-workspace denial)", async () => {
    await assertSucceeds(setDoc(doc(otto(), `workspaces/${X}/packs/xpack`), packData({ createdBy: "otto" })));
    await assertFails(getDoc(doc(tessa(), `workspaces/${X}/packs/xpack`)));
    await assertFails(setDoc(doc(tessa(), `workspaces/${X}/packs/xpack2`), packData({ createdBy: "tessa" })));
    await assertFails(getDoc(doc(tessa(), `workspaces/${X}/members/otto`)));
    await assertFails(getDoc(doc(tessa(), `workspaces/${X}`)));
  });

  it("queries: published packs, own progress, own memberships", async () => {
    const published = await getDocs(query(collection(lena(), ws("packs")), where("visibility", "==", "published")));
    expect(published.size).toBe(2);
    await assertFails(getDocs(collection(lena(), ws("packs"))));
  });

  it("assignments can be read by id or by a query on the learner's own batch", async () => {
    await assertSucceeds(getDoc(doc(lena(), ws("assignments/a1"))));
    // ...but the "my batch" query works for a learner who is in that batch, and only for their own batches.
    const own = await getDocs(query(collection(lena(), ws("assignments")), where("batchIds", "array-contains", "b1")));
    expect(own.size).toBe(1);
    await assertFails(getDocs(query(collection(lena(), ws("assignments")), where("batchIds", "array-contains", "b2"))));
    await assertFails(getDocs(collection(lena(), ws("assignments"))));
  });
});

describe("progress summaries", () => {
  const at = (key: string) => doc(lena(), ws(`progress/${key}`));

  it("a learner writes only their own summary, with a matching id and server time", async () => {
    await assertSucceeds(setDoc(at("lena_asgpack"), progressData("lena", "asgpack")));
    await assertSucceeds(updateDoc(at("lena_asgpack"), { counts: { answered: 4 }, updatedAt: serverTimestamp() }));
    await assertFails(setDoc(at("liam_asgpack"), progressData("liam", "asgpack")));
    await assertFails(setDoc(at("wrongkey"), progressData("lena", "asgpack")));
    await assertFails(setDoc(at("lena_nopack"), progressData("lena", "nopack")));
    await assertFails(setDoc(at("lena_drfpack"), progressData("lena", "drfpack"))); // a draft pack she cannot see
    await assertSucceeds(setDoc(at("lena_pubpack"), progressData("lena", "pubpack", { lastActive: Date.now() + 60_000 }))); // small clock skew
    await assertFails(setDoc(at("lena_asgpack"), progressData("lena", "asgpack", { updatedAt: past() })));
  });

  it("refuses forged owner, extra fields, a future activity time, oversize maps, and notes smuggled in", async () => {
    await assertFails(updateDoc(at("lena_pubpack"), { uid: "liam", updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(at("lena_pubpack"), { packId: "asgpack", updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(at("lena_pubpack"), { notes: "private", updatedAt: serverTimestamp() }));
    // A device whose clock runs fast still syncs: the times in a summary are the device's, not server time.
    await assertSucceeds(updateDoc(at("lena_pubpack"), { lastActive: Date.now() + 3_600_000, asOf: Date.now() + 3_600_000, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(at("lena_pubpack"), { counts: Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`k${i}`, i])), updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(at("lena_pubpack"), { mastery: Object.fromEntries(Array.from({ length: 2001 }, (_, i) => [`c${i}`, 0])), updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(at("lena_pubpack"), { mastery: "high", updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(at("lena_pubpack"), { asOf: -1, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(at("lena_pubpack"), { asOf: 1.5, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(at("lena_pubpack"), { v: 2, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(at("lena_pubpack"), { lastActive: serverTimestamp(), updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(at("lena_pubpack"), { lastActive: null, updatedAt: serverTimestamp() }));
  });

  it("staff in the workspace read summaries; other learners, outsiders, guests and visitors cannot", async () => {
    for (const db of [olive(), adam(), tessa(), lena()]) await assertSucceeds(getDoc(doc(db, ws("progress/lena_pubpack"))));
    for (const db of [dbFor("learner2"), otto(), dbFor("guest"), dbFor("anon")]) await assertFails(getDoc(doc(db, ws("progress/lena_pubpack"))));
    await assertFails(updateDoc(doc(tessa(), ws("progress/lena_pubpack")), { counts: { answered: 0 }, updatedAt: serverTimestamp() }));
    await assertFails(deleteDoc(doc(tessa(), ws("progress/lena_pubpack"))));
    await assertSucceeds(deleteDoc(doc(adam(), ws("progress/lena_pubpack"))));
  });
});

describe("private user data", () => {
  it("nobody but the learner can read their notes, raw events, state, devices or usage", async () => {
    for (const who of [olive(), adam(), tessa(), dbFor("learner2"), otto(), dbFor("guest"), dbFor("anon")]) {
      await assertFails(getDoc(doc(who, "users/lena/notes/n1")));
      await assertFails(getDocs(collection(who, "users/lena/notes")));
      await assertFails(getDoc(doc(who, "users/lena/events/session-0001")));
      await assertFails(getDocs(collection(who, "users/lena/events")));
      await assertFails(getDoc(doc(who, `users/lena/state/${W}~pubpack`)));
      await assertFails(getDoc(doc(who, "users/lena/devices/d1")));
      await assertFails(getDoc(doc(who, "users/lena/usage/20261120")));
      await assertFails(getDoc(doc(who, "users/lena")));
      await assertFails(setDoc(doc(who, "users/lena/notes/injected"), noteData()));
    }
    await assertSucceeds(getDoc(doc(lena(), "users/lena/notes/n1")));
  });

  it("a user cannot write into another user's tree even with valid data", async () => {
    await assertFails(setDoc(doc(tessa(), "users/lena/events/session-9999"), eventsData()));
    await assertFails(setDoc(doc(tessa(), `users/lena/state/${W}~asgpack`), stateData({ packId: "asgpack" })));
    await assertFails(setDoc(doc(tessa(), "users/lena/devices/dx"), deviceData()));
    await assertFails(setDoc(doc(tessa(), "users/lena/usage/20261121"), usageData()));
    await assertFails(setDoc(doc(tessa(), "users/lena"), profileData()));
  });

  it("study event batches are append-only, bounded, and have a server time", async () => {
    const at = (id: string) => doc(lena(), `users/lena/events/${id}`);
    await assertSucceeds(setDoc(at("session-0002"), eventsData(300)));
    await assertFails(setDoc(at("session-0003"), eventsData(301)));
    await assertFails(setDoc(at("session-0004"), eventsData(0)));
    await assertFails(setDoc(at("session-0005"), eventsData(2, { eventCount: 3 })));
    await assertFails(setDoc(at("session-0006"), eventsData(2, { createdAt: past() })));
    await assertFails(setDoc(at("session-0007"), eventsData(2, { extra: 1 })));
    await assertFails(setDoc(at("session-0008"), eventsData(2, { deviceId: "" })));
    await assertFails(setDoc(at("session-0010"), eventsData(2, { startedAt: 10, endedAt: 5 })));
    const { startedAt: _omitted, ...noStart } = eventsData(2);
    await assertFails(setDoc(at("session-0011"), noStart));
    await assertFails(setDoc(at("s_" + "x".repeat(199)), eventsData(2)));
    await assertSucceeds(setDoc(at("s_" + "x".repeat(198)), eventsData(2)));
    await assertFails(setDoc(at("session-0009"), eventsData(2, { schemaVersion: 2 })));
    await assertFails(setDoc(at("s1"), eventsData(2))); // id too short
    await assertFails(setDoc(at("session 10"), eventsData(2)));
    // Replaying an id is an update, which is refused; so are edits and deletes.
    await assertFails(setDoc(at("session-0001"), eventsData(2)));
    await assertFails(updateDoc(at("session-0001"), { events: [], eventCount: 0 }));
    await assertFails(updateDoc(at("session-0001"), { deviceId: "d9" }));
    await assertFails(deleteDoc(at("session-0001")));
  });

  it("profile, state, notes, devices and usage are validated on create and on update", async () => {
    const newUser = dbOf("nina");
    await assertSucceeds(setDoc(doc(newUser, "users/nina"), profileData()));
    await assertFails(setDoc(doc(dbOf("nina2"), "users/nina2"), profileData({ email: "x@y.z" })));
    await assertFails(setDoc(doc(dbOf("nina2"), "users/nina2"), profileData({ createdAt: past() })));
    await assertFails(setDoc(doc(dbOf("nina2"), "users/nina2"), profileData({ displayName: "x".repeat(81) })));
    await assertFails(setDoc(doc(dbOf("nina2"), "users/nina2"), profileData({ defaultWorkspaceId: "x".repeat(141) })));
    await assertFails(setDoc(doc(dbOf("nina2"), "users/nina2"), profileData({ settings: Object.fromEntries(Array.from({ length: 31 }, (_, i) => [`k${i}`, i])) })));
    await assertFails(setDoc(doc(dbOf("nina2"), "users/nina2"), profileData({ isAdmin: true })));
    await assertFails(updateDoc(doc(lena(), "users/lena"), { createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(lena(), "users/lena"), { displayName: "Lena" }));
    await assertFails(updateDoc(doc(lena(), "users/lena"), { role: "admin", updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(lena(), "users/lena"), { displayName: "Lena K", updatedAt: serverTimestamp() }));

    const note = (id: string) => doc(lena(), `users/lena/notes/${id}`);
    await assertSucceeds(setDoc(note("n2"), noteData()));
    await assertFails(setDoc(note("n3"), noteData({ body: "x".repeat(20001) })));
    await assertSucceeds(setDoc(note("n4"), noteData({ body: "x".repeat(20000) })));
    await assertFails(setDoc(note("n5"), noteData({ kind: "essay" })));
    await assertFails(setDoc(note("n6"), noteData({ createdAt: past() })));
    await assertFails(setDoc(note("n7"), noteData({ extra: "x" })));
    await assertFails(setDoc(note("n8"), noteData({ anchor: "x".repeat(501) })));
    await assertFails(setDoc(note("n9"), noteData({ packId: "Not A Pack Id" })));
    await assertFails(updateDoc(note("n1"), { createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(note("n1"), { body: "x".repeat(20001), updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(note("n1"), { body: "edited" }));
    await assertFails(updateDoc(note("n1"), { sharedWith: ["tessa"], updatedAt: serverTimestamp() }));

    const state = (id: string) => doc(lena(), `users/lena/state/${id}`);
    await assertSucceeds(setDoc(state(`${W}~asgpack`), stateData({ packId: "asgpack" })));
    // The id must be workspaceId~packId: the same pack id in two workspaces never collides.
    await assertSucceeds(setDoc(state(`${X}~asgpack`), stateData({ packId: "asgpack", workspaceId: X })));
    await assertFails(setDoc(state("asgpack"), stateData({ packId: "asgpack" })));
    await assertFails(setDoc(state(`${X}~asgpack`), stateData({ packId: "asgpack", workspaceId: W })));
    await assertFails(setDoc(state("algebra"), stateData({ packId: "other" })));
    await assertFails(setDoc(state("algebra"), stateData({ updatedAt: past() })));
    // The snapshot is the learner model's, bounded.
    const at2 = `${W}~asgpack`;
    const many = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`k${i}`, 0]));
    const asg = (over: Record<string, unknown> = {}, stateOver: Record<string, unknown> = {}) =>
      stateData({ packId: "asgpack", snapshot: snapshotData("asgpack", over, stateOver) });
    await assertSucceeds(setDoc(state(at2), asg({ eventWatermark: null, eventCount: 0 }, { eventWatermark: null, eventCount: 0, concepts: {}, recentIds: [] })));
    await assertSucceeds(setDoc(state(at2), { ...asg(), cursor: "c-12" }));
    await assertFails(setDoc(state(at2), { ...asg(), cursor: "x".repeat(201) }));
    await assertFails(setDoc(state(at2), asg({}, { cards: many(5001) })));
    await assertFails(setDoc(state(at2), asg({}, { concepts: many(2001) })));
    await assertFails(setDoc(state(at2), asg({}, { days: many(4001) })));
    await assertFails(setDoc(state(at2), asg({}, { recentIds: Array.from({ length: 501 }, (_, i) => `e${i}`) })));
    await assertFails(setDoc(state(at2), asg({ eventWatermark: { evil: 1 } })));
    await assertFails(setDoc(state(at2), asg({}, { eventWatermark: { ts: 1 } })));
    await assertFails(setDoc(state(at2), asg({ format: 2 })));
    await assertFails(setDoc(state(at2), asg({ extra: 1 })));
    await assertFails(setDoc(state(at2), asg({}, { extra: 1 })));
    await assertFails(setDoc(state(at2), asg({ packId: "pubpack" }))); // snapshot for another pack
    await assertFails(setDoc(state(at2), asg({}, { packId: "pubpack" })));
    await assertFails(setDoc(state(at2), stateData({ packId: "asgpack", snapshot: "not a map" })));
    await assertFails(updateDoc(state(`${W}~pubpack`), { packId: "asgpack", updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(state(`${W}~pubpack`), { workspaceId: X, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(state(`${W}~pubpack`), { version: 0, updatedAt: serverTimestamp() }));

    const device = (id: string) => doc(lena(), `users/lena/devices/${id}`);
    await assertSucceeds(setDoc(device("d2"), deviceData()));
    await assertFails(setDoc(device("d3"), deviceData({ capabilities: { localModel: "maybe" } })));
    await assertFails(setDoc(device("d3"), deviceData({ capabilities: { isRoot: true } })));
    await assertFails(setDoc(device("d3"), deviceData({ lastSeen: past() })));
    await assertFails(setDoc(device("bad id"), deviceData()));
    await assertFails(updateDoc(device("d1"), { createdAt: serverTimestamp(), lastSeen: serverTimestamp() }));

    const usage = (id: string) => doc(lena(), `users/lena/usage/${id}`);
    await assertSucceeds(setDoc(usage("20261121"), usageData()));
    await assertFails(setDoc(usage("2026-11-22"), usageData()));
    await assertFails(setDoc(usage("20261122"), usageData({ cloudCalls: -1 })));
    await assertFails(setDoc(usage("20261122"), usageData({ cloudCalls: 1.5 })));
    await assertFails(setDoc(usage("20261122"), usageData({ costEstMicros: 2_000_000_000 })));
    await assertFails(setDoc(usage("20261122"), usageData({ updatedAt: past() })));
  });

  it("guests have only their personal bootstrap: nothing under users/{uid} (the app keeps a guest on the device) and nothing in a shared workspace", async () => {
    const guest = dbFor("guest");
    await assertFails(setDoc(doc(guest, "users/gus"), profileData()));
    await assertFails(setDoc(doc(guest, "users/gus/events/guest-session-1"), eventsData()));
    await assertFails(setDoc(doc(guest, "users/gus/notes/n1"), noteData()));
    const batch = writeBatch(guest);
    batch.set(doc(guest, "workspaces", "p_gus"), wsData({ ownerUid: "gus", type: "personal", name: "Personal" }));
    batch.set(doc(guest, "workspaces", "p_gus", "members", "gus"), memberData("owner"));
    await assertSucceeds(batch.commit());
    await assertFails(setDoc(doc(guest, ws("packs/gp")), packData({ createdBy: "gus" })));
    // ...and a guest cannot fill storage with content in their own personal workspace either.
    await assertFails(setDoc(doc(guest, "workspaces/p_gus/packs/gp"), packData({ createdBy: "gus" })));
    await assertFails(setDoc(doc(guest, "workspaces/p_gus/sources/s1"), sourceData({ createdBy: "gus" })));
    await assertFails(getDoc(doc(guest, ws("packs/pubpack"))));
    await assertFails(setDoc(doc(guest, `shares/${SHARE_NEW}`), shareData({ createdBy: "gus" })));
  });
});

describe("copy-by-link shares", () => {
  const policy = (allowLinkSharing: boolean) =>
    updateDoc(doc(olive(), "workspaces", W), { policy: { allowLinkSharing, deviceOnly: false } });

  it("are created by staff only while the workspace allows link sharing, and stop working when it is switched off", async () => {
    await assertSucceeds(setDoc(doc(tessa(), `shares/${SHARE_NEW}`), shareData({ createdBy: "tessa" })));
    await assertSucceeds(getDoc(doc(otto(), `shares/${SHARE_NEW}`)));
    await policy(false);
    await assertFails(getDoc(doc(otto(), `shares/${SHARE_NEW}`)));
    await assertFails(getDoc(doc(lena(), `shares/${SHARE}`)));
    await assertFails(setDoc(doc(tessa(), "shares/ShareTokenSecondAAAAAAA"), shareData({ createdBy: "tessa" })));
    await policy(true);
    await assertSucceeds(getDoc(doc(otto(), `shares/${SHARE_NEW}`)));
  });

  it("are refused when the workspace has no policy at all (link sharing is off by default)", async () => {
    // X has no policy field. Give it a published version so only the policy can refuse the share.
    const batch = writeBatch(otto());
    batch.set(doc(otto(), `workspaces/${X}/packs/xpack`), packData({ createdBy: "otto" }));
    batch.set(doc(otto(), `workspaces/${X}/packs/xpack/versions/1`), versionData(1, { createdBy: "otto" }));
    await assertSucceeds(batch.commit());
    const publish = writeBatch(otto());
    publish.update(doc(otto(), `workspaces/${X}/packs/xpack/versions/1`), { status: "published", publishedAt: serverTimestamp(), checksum: HEX });
    publish.update(doc(otto(), `workspaces/${X}/packs/xpack`), { currentVersion: 1, visibility: "published", updatedAt: serverTimestamp() });
    await assertSucceeds(publish.commit());
    await assertFails(setDoc(doc(otto(), `shares/${SHARE_NEW}`), shareData({ createdBy: "otto", wid: X, pid: "xpack" })));
    // Switching the policy on makes the very same share valid, so the policy was the only obstacle.
    await assertSucceeds(updateDoc(doc(otto(), "workspaces", X), { policy: { allowLinkSharing: true, deviceOnly: false } }));
    await assertSucceeds(setDoc(doc(otto(), `shares/${SHARE_NEW}`), shareData({ createdBy: "otto", wid: X, pid: "xpack" })));
  });

  it("refuse learners, outsiders, forged creators, other workspaces, and malformed tokens or fields", async () => {
    await assertFails(setDoc(doc(lena(), `shares/${SHARE_NEW}`), shareData({ createdBy: "lena" })));
    await assertFails(setDoc(doc(otto(), `shares/${SHARE_NEW}`), shareData({ createdBy: "otto" })));
    await assertFails(setDoc(doc(tessa(), `shares/${SHARE_NEW}`), shareData({ createdBy: "olive" })));
    await assertFails(setDoc(doc(tessa(), `shares/${SHARE_NEW}`), shareData({ createdBy: "tessa", wid: X })));
    await assertFails(setDoc(doc(tessa(), `shares/${SHARE_NEW}`), shareData({ createdBy: "tessa", createdAt: past() })));
    await assertFails(setDoc(doc(tessa(), `shares/${SHARE_NEW}`), shareData({ createdBy: "tessa", extra: 1 })));
    await assertFails(setDoc(doc(tessa(), `shares/${SHARE_NEW}`), shareData({ createdBy: "tessa", version: 9 })));
    await assertFails(setDoc(doc(tessa(), `shares/${SHARE_NEW}`), shareData({ createdBy: "tessa", pid: "nopack" })));
    await assertFails(setDoc(doc(tessa(), "shares/guessable"), shareData({ createdBy: "tessa" })));
    await assertFails(updateDoc(doc(tessa(), `shares/${SHARE}`), { version: 2 }));
    await assertFails(updateDoc(doc(olive(), `shares/${SHARE}`), { wid: X }));
  });

  it("an Admin can find a workspace's links to revoke them; a Teacher or outsider cannot list", async () => {
    const byWorkspace = query(collection(adam(), "shares"), where("wid", "==", W));
    expect((await getDocs(byWorkspace)).size).toBe(1);
    await assertFails(getDocs(query(collection(tessa(), "shares"), where("wid", "==", W))));
    await assertFails(getDocs(query(collection(otto(), "shares"), where("wid", "==", W))));
  });

  it("only the creator Teacher (not another Teacher) can revoke their link", async () => {
    await seedMember(W, "tina", "teacher", ["b1"]);
    await assertFails(deleteDoc(doc(dbOf("tina"), `shares/${SHARE}`)));
    await assertSucceeds(deleteDoc(doc(tessa(), `shares/${SHARE}`)));
  });

  it("can be revoked by the creator or an Owner/Admin, but not by other teachers or learners", async () => {
    await assertFails(deleteDoc(doc(lena(), `shares/${SHARE}`)));
    await assertFails(deleteDoc(doc(otto(), `shares/${SHARE}`)));
    await assertSucceeds(deleteDoc(doc(adam(), `shares/${SHARE}`)));
  });
});

// Helper that writes an invite with rules disabled.
import { environment } from "./harness";
async function env_set_invite(code: string, data: Record<string, unknown>) {
  await environment().withSecurityRulesDisabled(async (ctx) => {
    const stamped = Object.fromEntries(
      Object.entries(data).map(([k, v]) => [k, v && typeof v === "object" && "_methodName" in (v as object) ? Timestamp.now() : v]),
    );
    await setDoc(doc(ctx.firestore() as never, ws(`invites/${code}`)), stamped);
  });
}
void Bytes;
