import { beforeEach, describe, expect, it } from "vitest";
import { Timestamp, doc, getDoc, getDocs, collection, setDoc } from "firebase/firestore";
import { PackSchema } from "@learning-os/schema";
import { MemoryPackRepository } from "../../apps/web/src/packs/memoryRepository";
import { listRemotePacks, publishPack, type PackStoreDeps } from "../../apps/web/src/packs/cloudStore";
import sample from "../../apps/web/src/packs/samples/sample-math-8.json";
import { assignPack, listAssignments } from "../../apps/web/src/workspace/assignments";
import {
  GroupError,
  createBatch,
  createGroupWorkspace,
  createInvite,
  deleteBatch,
  inviteToken,
  joinWithInvite,
  listBatches,
  listInvites,
  listMembers,
  listMyGroups,
  parseInvite,
  readInvite,
  renameBatch,
  setInviteDisabled,
  updateMember,
  removeMember,
} from "../../apps/web/src/workspace/groups";
import { W, dbOf, environment, inviteData, seedMember, useRulesEnvironment } from "./harness";

/**
 * Group workspaces, invites, joining, members, batches and assignments, through the app's own functions against the
 * Firestore emulator and the real rules (nothing here touches a real project). In workspace W: `olive` is Owner, `adam`
 * Admin, `tessa` a Teacher in batch b1, `lena` a Learner in b1, `liam` a Learner in b2.
 */
useRulesEnvironment("demo-learning-os-groups", false);

const me = (uid: string, over: { isAnonymous?: boolean; displayName?: string } = {}) => ({ uid, ...over });
const ws = { id: W, name: "Class 8" };
const code = async (who: string, invite: Parameters<typeof createInvite>[3]) => createInvite(dbOf(who), me(who), ws, invite);
const denied = (promise: Promise<unknown>) => expect(promise).rejects.toMatchObject({ code: "denied" });

beforeEach(async () => {
  await environment().withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), `workspaces/${W}`), { name: "Class 8", type: "group", ownerUid: "olive", plan: "free", createdAt: Timestamp.now() });
  });
  await seedMember(W, "olive", "owner");
  await seedMember(W, "adam", "admin");
  await seedMember(W, "tessa", "teacher", ["b1"]);
  await seedMember(W, "lena", "learner", ["b1"]);
  await seedMember(W, "liam", "learner", ["b2"]);
});

describe("invite links", () => {
  it("round-trips a link, a bare token and pasted text, and rejects anything else", () => {
    const token = inviteToken("wAbCdEfGhIjKlMnOpQrS", "abcdefghijklmnopqrstuv");
    expect(parseInvite(`https://learn.example/join/${token}`)).toEqual({ workspaceId: "wAbCdEfGhIjKlMnOpQrS", code: "abcdefghijklmnopqrstuv" });
    expect(parseInvite(`  learn.example/join/${token}?x=1  `)?.code).toBe("abcdefghijklmnopqrstuv");
    expect(parseInvite(token)?.workspaceId).toBe("wAbCdEfGhIjKlMnOpQrS");
    expect(parseInvite("hello")).toBeNull();
    expect(parseInvite("")).toBeNull();
    expect(parseInvite("https://learn.example/join/short.code")).toBeNull();
  });
});

describe("creating a workspace", () => {
  it("makes a group with the creator as Owner, which then shows in their workspaces and nobody else's", async () => {
    const created = await createGroupWorkspace(dbOf("newbie"), me("newbie", { displayName: "Nia" }), "  Maths study group ");
    expect(created).toMatchObject({ name: "Maths study group", type: "group", role: "owner" });
    expect(await listMyGroups(dbOf("newbie"), "newbie")).toEqual([expect.objectContaining({ id: created.id, role: "owner", name: "Maths study group" })]);
    expect(await listMyGroups(dbOf("liam"), "liam")).toEqual([expect.objectContaining({ id: W, role: "learner", batchIds: ["b2"] })]);
  });
  it("refuses a guest and an empty name before anything is sent", async () => {
    await expect(createGroupWorkspace(dbOf("g"), me("g", { isAnonymous: true }), "Class")).rejects.toMatchObject({ code: "guest" });
    await expect(createGroupWorkspace(dbOf("newbie"), me("newbie"), "   ")).rejects.toMatchObject({ code: "invalid" });
  });
});

describe("who may invite", () => {
  it("lets the Owner invite any role, an Admin teachers and learners, and nobody below invite an Admin", async () => {
    await code("olive", { role: "admin", batchIds: [], maxUses: 9, days: 7 });
    await code("olive", { role: "teacher", batchIds: [], maxUses: 9, days: 7 });
    await code("adam", { role: "teacher", batchIds: [], maxUses: 1, days: 7 });
    await denied(code("adam", { role: "admin", batchIds: [], maxUses: 1, days: 7 }));
    await denied(code("tessa", { role: "teacher", batchIds: ["b1"], maxUses: 1, days: 7 }));
    await denied(code("lena", { role: "learner", batchIds: ["b1"], maxUses: 1, days: 7 }));
  });

  it("limits a Teacher's learner invites to batches they belong to", async () => {
    await code("tessa", { role: "learner", batchIds: ["b1"], maxUses: 30, days: 14 });
    await denied(code("tessa", { role: "learner", batchIds: ["b2"], maxUses: 30, days: 14 }));
    await denied(code("tessa", { role: "learner", batchIds: [], maxUses: 30, days: 14 }));
  });

  it("makes staff invites single use whatever was asked", async () => {
    const teacher = await code("olive", { role: "teacher", batchIds: ["b1"], maxUses: 50, days: 7 });
    expect((await readInvite(dbOf("newbie"), W, teacher))?.maxUses).toBe(1);
  });

  it("lists exactly what each role may see", async () => {
    const adminInvite = await code("olive", { role: "admin", batchIds: [], maxUses: 1, days: 7 });
    const teacherInvite = await code("olive", { role: "teacher", batchIds: [], maxUses: 1, days: 7 });
    const mine = await code("tessa", { role: "learner", batchIds: ["b1"], maxUses: 30, days: 14 });
    const others = await code("adam", { role: "learner", batchIds: ["b2"], maxUses: 30, days: 14 });
    const ids = async (who: string, role: "owner" | "admin" | "teacher") => (await listInvites(dbOf(who), W, { uid: who, role })).map((i) => i.code).sort();
    expect(await ids("olive", "owner")).toEqual([adminInvite, teacherInvite, mine, others].sort());
    expect(await ids("adam", "admin")).toEqual([teacherInvite, mine, others].sort()); // never the admin invite
    expect(await ids("tessa", "teacher")).toEqual([mine]); // only their own
    await expect(listInvites(dbOf("lena"), W, { uid: "lena", role: "teacher" })).rejects.toMatchObject({ code: "denied" });
  });

  it("lets a Teacher switch their invite off, but not back on", async () => {
    const mine = await code("tessa", { role: "learner", batchIds: ["b1"], maxUses: 30, days: 14 });
    await setInviteDisabled(dbOf("tessa"), W, mine, true);
    await denied(setInviteDisabled(dbOf("tessa"), W, mine, false));
    await setInviteDisabled(dbOf("adam"), W, mine, false);
  });
});

describe("joining", () => {
  it("joins a learner with the invite's role and batches, counts the use, and says already when they are in", async () => {
    const link = await code("tessa", { role: "learner", batchIds: ["b1"], maxUses: 30, days: 14 });
    expect(await readInvite(dbOf("newbie"), W, link)).toMatchObject({ workspaceName: "Class 8", role: "learner", batchIds: ["b1"], uses: 0 });
    expect(await joinWithInvite(dbOf("newbie"), me("newbie", { displayName: "Nia" }), W, link)).toBe("joined");
    const member = (await getDoc(doc(dbOf("olive"), `workspaces/${W}/members/newbie`))).data()!;
    expect(member).toMatchObject({ role: "learner", batchIds: ["b1"], uid: "newbie", inviteCode: link, displayName: "Nia" });
    expect((await readInvite(dbOf("olive"), W, link))?.uses).toBe(1);
    expect(await joinWithInvite(dbOf("newbie"), me("newbie"), W, link)).toBe("already");
    expect((await readInvite(dbOf("olive"), W, link))?.uses).toBe(1);
    expect((await listMyGroups(dbOf("newbie"), "newbie")).map((g) => [g.id, g.role])).toEqual([[W, "learner"]]);
  });

  it("admits one person to a staff invite and says it is used up to the next", async () => {
    const link = await code("olive", { role: "teacher", batchIds: ["b1"], maxUses: 1, days: 7 });
    expect(await joinWithInvite(dbOf("first"), me("first"), W, link)).toBe("joined");
    await expect(joinWithInvite(dbOf("second"), me("second"), W, link)).rejects.toMatchObject({ code: "used-up" });
    expect((await getDoc(doc(dbOf("olive"), `workspaces/${W}/members/second`))).exists()).toBe(false);
  });

  it("refuses a switched-off, an expired and an unknown invite with their own reasons", async () => {
    const off = await code("olive", { role: "learner", batchIds: [], maxUses: 5, days: 7 });
    await setInviteDisabled(dbOf("olive"), W, off, true);
    await expect(joinWithInvite(dbOf("newbie"), me("newbie"), W, off)).rejects.toMatchObject({ code: "invalid" });
    await environment().withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), `workspaces/${W}/invites/ExpiredExpiredExpiredAA`), inviteData({ expiresAt: Timestamp.fromDate(new Date("2020-01-01")), createdAt: Timestamp.now() }));
    });
    await expect(joinWithInvite(dbOf("newbie"), me("newbie"), W, "ExpiredExpiredExpiredAA")).rejects.toMatchObject({ code: "expired" });
    await expect(joinWithInvite(dbOf("newbie"), me("newbie"), W, "NoSuchInviteNoSuchInvite")).rejects.toMatchObject({ code: "invalid" });
    expect(await readInvite(dbOf("newbie"), W, "NoSuchInviteNoSuchInvite")).toBeNull();
  });

  it("refuses a guest, and an invite whose creator was demoted", async () => {
    const link = await code("tessa", { role: "learner", batchIds: ["b1"], maxUses: 30, days: 14 });
    await expect(joinWithInvite(dbOf("guest"), me("gus", { isAnonymous: true }), W, link)).rejects.toMatchObject({ code: "guest" });
    await updateMember(dbOf("olive"), W, "tessa", { role: "learner", batchIds: ["b1"] });
    await denied(joinWithInvite(dbOf("newbie"), me("newbie"), W, link));
  });
});

describe("members and batches", () => {
  it("lists members for staff only, and lets the Owner change a role and an Admin only between Teacher and Learner", async () => {
    expect((await listMembers(dbOf("olive"), W)).map((m) => m.uid)).toEqual(["adam", "lena", "liam", "olive", "tessa"]);
    await denied(listMembers(dbOf("lena"), W));
    await updateMember(dbOf("adam"), W, "lena", { role: "teacher", batchIds: ["b1", "b2"] });
    await denied(updateMember(dbOf("adam"), W, "lena", { role: "admin", batchIds: [] }));
    await denied(updateMember(dbOf("tessa"), W, "liam", { role: "learner", batchIds: ["b1"] }));
    await updateMember(dbOf("olive"), W, "lena", { role: "admin", batchIds: [] });
  });

  it("removes members by the rules: an Admin a learner, nobody the Owner or themselves", async () => {
    await removeMember(dbOf("adam"), W, "liam");
    await denied(removeMember(dbOf("adam"), W, "olive"));
    await denied(removeMember(dbOf("tessa"), W, "lena"));
    expect((await getDoc(doc(dbOf("olive"), `workspaces/${W}/members/liam`))).exists()).toBe(false);
  });

  it("lets staff create, rename and delete batches and keeps a learner from it", async () => {
    const batch = await createBatch(dbOf("tessa"), me("tessa"), W, "Batch 8A");
    await renameBatch(dbOf("tessa"), W, batch.id, "Batch 8B");
    expect((await listBatches(dbOf("olive"), W)).map((b) => b.name)).toEqual(["Batch 8B"]);
    await denied(createBatch(dbOf("lena"), me("lena"), W, "Mine"));
    await deleteBatch(dbOf("tessa"), W, batch.id);
    expect(await listBatches(dbOf("olive"), W)).toEqual([]);
    await expect(createBatch(dbOf("tessa"), me("tessa"), W, "  ")).rejects.toBeInstanceOf(GroupError);
  });
});

describe("assigning packs", () => {
  const repo = () => new MemoryPackRepository();
  const publisher = async (): Promise<{ deps: PackStoreDeps; packId: string }> => {
    const deps = { db: dbOf("olive"), uid: "olive", repo: repo() };
    const pack = PackSchema.parse(sample);
    await deps.repo.save(W, pack, { version: 1, origin: "local" });
    return { deps, packId: pack.id };
  };
  const learner = (uid: string): PackStoreDeps => ({ db: dbOf(uid), uid, repo: repo() });

  it("publishes to chosen batches only: those learners see the pack, others do not", async () => {
    const { deps, packId } = await publisher();
    await publishPack(deps, W, packId, { batchIds: ["b1"] });
    const pack = (await getDoc(doc(dbOf("olive"), `workspaces/${W}/packs/${packId}`))).data()!;
    expect(pack).toMatchObject({ visibility: "assigned", assignedBatchIds: ["b1"], currentVersion: 1 });
    // The learner in b1 reaches it through an assignment; the learner in b2 does not.
    await assignPack(dbOf("olive"), me("olive"), W, { packId, version: 1, batchIds: ["b1"] });
    expect((await listRemotePacks(learner("lena"), W)).map((p) => p.packId)).toEqual([packId]);
    expect(await listRemotePacks(learner("liam"), W)).toEqual([]);
  });

  it("adds a batch to an assigned pack with a later assignment, in one commit", async () => {
    const { deps, packId } = await publisher();
    await publishPack(deps, W, packId, { batchIds: ["b1"] });
    await assignPack(dbOf("tessa"), me("tessa"), W, { packId, version: 1, batchIds: ["b1", "b2"], dueAt: Date.now() + 86_400_000 });
    const pack = (await getDoc(doc(dbOf("olive"), `workspaces/${W}/packs/${packId}`))).data()!;
    expect(pack.assignedBatchIds.sort()).toEqual(["b1", "b2"]);
    expect((await listRemotePacks(learner("liam"), W)).map((p) => p.packId)).toEqual([packId]);
    const rows = await listAssignments(dbOf("olive"), W);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ packId, version: 1, batchIds: ["b1", "b2"] });
    expect(rows[0]!.dueAt).toBeGreaterThan(Date.now());
  });

  it("keeps a pack published to everyone as it is when it is assigned (only the due date is new)", async () => {
    const { deps, packId } = await publisher();
    await publishPack(deps, W, packId);
    await assignPack(dbOf("olive"), me("olive"), W, { packId, version: 1, batchIds: ["b2"] });
    expect((await getDoc(doc(dbOf("olive"), `workspaces/${W}/packs/${packId}`))).data()).toMatchObject({ visibility: "published", assignedBatchIds: [] });
    expect((await listRemotePacks(learner("liam"), W)).map((p) => p.packId)).toEqual([packId]);
  });

  it("refuses to publish to batches a pack already published to everyone, and an assignment by a learner", async () => {
    const { deps, packId } = await publisher();
    await publishPack(deps, W, packId);
    await deps.repo.save(W, PackSchema.parse(sample), { version: 2, origin: "local" });
    await expect(publishPack(deps, W, packId, { localVersion: 2, batchIds: ["b1"] })).rejects.toMatchObject({ code: "stale" });
    await denied(assignPack(dbOf("lena"), me("lena"), W, { packId, version: 1, batchIds: ["b1"] }));
    await expect(assignPack(dbOf("olive"), me("olive"), W, { packId, version: 1, batchIds: [] })).rejects.toMatchObject({ code: "invalid" });
    await expect(assignPack(dbOf("olive"), me("olive"), W, { packId, version: 5, batchIds: ["b1"] })).rejects.toMatchObject({ code: "invalid" });
  });

  it("lets a learner read only their own batches' assignments", async () => {
    const { deps, packId } = await publisher();
    await publishPack(deps, W, packId, { batchIds: ["b1", "b2"] });
    await assignPack(dbOf("olive"), me("olive"), W, { packId, version: 1, batchIds: ["b1"] });
    await assignPack(dbOf("olive"), me("olive"), W, { packId, version: 1, batchIds: ["b2"] });
    const snap = await getDocs(collection(dbOf("olive"), `workspaces/${W}/assignments`));
    expect(snap.size).toBe(2);
    await denied(listAssignments(dbOf("lena"), W));
  });
});

describe("review follow-ups", () => {
  it("admits everyone who scans one multi-use QR code at the same time, not just the first", async () => {
    const link = await code("tessa", { role: "learner", batchIds: ["b1"], maxUses: 30, days: 14 });
    const people = ["s1", "s2", "s3", "s4", "s5"];
    const results = await Promise.allSettled(people.map((p) => joinWithInvite(dbOf(p), me(p), W, link)));
    // Each read the same count, so each used to write the same absolute number and all but one were refused.
    expect(results.map((r) => r.status)).toEqual(people.map(() => "fulfilled"));
    expect((await readInvite(dbOf("olive"), W, link))?.uses).toBe(5);
  });

  it("lets a learner in two batches find a pack assigned to only one of them", async () => {
    await seedMember(W, "lola", "learner", ["b1", "b2"]);
    const repo = new MemoryPackRepository();
    const deps = { db: dbOf("olive"), uid: "olive", repo };
    const pack = PackSchema.parse(sample);
    await repo.save(W, pack, { version: 1, origin: "local" });
    await publishPack(deps, W, pack.id, { batchIds: ["b2"] });
    await assignPack(dbOf("olive"), me("olive"), W, { packId: pack.id, version: 1, batchIds: ["b2"] });
    const found = await listRemotePacks({ db: dbOf("lola"), uid: "lola", repo: new MemoryPackRepository() }, W);
    expect(found.map((p) => p.packId)).toEqual([pack.id]);
  });
});

describe("insights: progress summaries", () => {
  it("lets staff read the numbers learners' devices wrote for a pack, and no learner read the others' (levels and counters only)", async () => {
    const { loadProgress } = await import("../../apps/web/src/workspace/insights");
    const { progressData } = await import("./harness");
    await environment().withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), `workspaces/${W}/packs/pubpack`), { title: "P", subjectProfile: "x", level: "L", language: "en", currentVersion: 1, visibility: "published", assignedBatchIds: [], createdBy: "olive", createdAt: Timestamp.now(), updatedAt: Timestamp.now() });
      await setDoc(doc(context.firestore(), `workspaces/${W}/progress/lena_pubpack`), { ...progressData("lena"), updatedAt: Timestamp.now() });
      await setDoc(doc(context.firestore(), `workspaces/${W}/progress/liam_pubpack`), { ...progressData("liam"), updatedAt: Timestamp.now() });
    });
    const rows = await loadProgress(dbOf("tessa"), W, "pubpack");
    expect(rows.map((r) => r.uid).sort()).toEqual(["lena", "liam"]);
    expect(rows[0]!.mastery.c1).toMatchObject({ level: 1, attempts: 3 });
    expect(Object.keys(rows[0]!).sort()).toEqual(["asOf", "counts", "lastActive", "mastery", "uid"]);
    await expect(loadProgress(dbOf("lena"), W, "pubpack")).rejects.toMatchObject({ code: "permission-denied" });
  });
});
