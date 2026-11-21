import { describe, expect, it } from "vitest";
import { doc, getDoc, setDoc, updateDoc } from "firebase/firestore";
import { DEFAULT_WORKSPACE_POLICY } from "@learning-os/schema";
import { readWorkspacePolicy, saveWorkspacePolicy } from "../../apps/web/src/workspace/policy";
import { ADMINS, SHARE, SHARE_NEW, W, X, assertFails, assertSucceeds, dbFor, matrix, shareData, useRulesEnvironment, type Actor } from "./harness";

/**
 * Workspace policy (MD-289): who can write it, what it may hold, and how the sharing settings change what the rules allow.
 * Seeded workspace W has policy { allowLinkSharing: true, deviceOnly: false }; olive is Owner, adam Admin, tessa a Teacher,
 * lena and liam Learners, otto owns a different workspace X (which has no policy).
 */
useRulesEnvironment("demo-learning-os-policy");

const base = { allowLinkSharing: true, deviceOnly: false };
const write = (policy: Record<string, unknown>) => (db: ReturnType<typeof dbFor>) => updateDoc(doc(db, "workspaces", W), { policy });

describe("who can write the policy", () => {
  matrix("set a limit and device-only", write({ ...base, deviceOnly: true, cloudCallsPerLearnerPerDay: 20 }), ADMINS);
  matrix("switch link sharing off", write({ allowLinkSharing: false, deviceOnly: false }), ADMINS);
  matrix("restrict link sharing to admins", write({ ...base, linkSharingBy: "admins" }), ADMINS);

  it("is readable by every member and by nobody outside the workspace", async () => {
    for (const actor of ["owner", "admin", "teacher", "learner", "learner2"] as const) {
      expect((await readWorkspacePolicy(dbFor(actor), W)).allowLinkSharing).toBe(true);
    }
    await assertFails(readWorkspacePolicy(dbFor("other"), W));
    await assertFails(readWorkspacePolicy(dbFor("anon"), W));
  });

  it("is saved and read back through the app's own functions, with an off setting left out of the document", async () => {
    await saveWorkspacePolicy(dbFor("admin"), W, { allowLinkSharing: true, deviceOnly: true, cloudCallsPerLearnerPerDay: 15, linkSharingBy: "admins" });
    expect(await readWorkspacePolicy(dbFor("learner"), W)).toEqual({ allowLinkSharing: true, deviceOnly: true, cloudCallsPerLearnerPerDay: 15, linkSharingBy: "admins" });
    await saveWorkspacePolicy(dbFor("owner"), W, { allowLinkSharing: false, deviceOnly: false, linkSharingBy: "admins" });
    expect((await getDoc(doc(dbFor("owner"), "workspaces", W))).get("policy")).toEqual({ allowLinkSharing: false, deviceOnly: false });
    await assertFails(saveWorkspacePolicy(dbFor("teacher"), W, { allowLinkSharing: true, deviceOnly: true }));
    await assertFails(saveWorkspacePolicy(dbFor("learner"), W, { allowLinkSharing: true, deviceOnly: true }));
  });

  it("cannot be lifted by a Teacher or Learner, or written from another workspace", async () => {
    await assertFails(updateDoc(doc(dbFor("other"), "workspaces", W), { policy: { ...base, deviceOnly: true } }));
    await updateDoc(doc(dbFor("owner"), "workspaces", W), { policy: { ...base, deviceOnly: true } });
    await assertFails(updateDoc(doc(dbFor("teacher"), "workspaces", W), { policy: base }));
    await assertFails(updateDoc(doc(dbFor("learner"), "workspaces", W), { policy: base }));
    expect((await readWorkspacePolicy(dbFor("learner"), W)).deviceOnly).toBe(true);
  });

  it("falls back to the defaults for a workspace without a policy", async () => {
    expect(await readWorkspacePolicy(dbFor("other"), X)).toEqual(DEFAULT_WORKSPACE_POLICY);
  });
});

describe("what the policy may hold", () => {
  const admin = () => dbFor("admin");
  const put = (policy: unknown) => updateDoc(doc(admin(), "workspaces", W), { policy });

  it("accepts a limit from 1 to 1000 and refuses anything else", async () => {
    for (const ok of [1, 20, 1000]) await assertSucceeds(put({ ...base, cloudCallsPerLearnerPerDay: ok }));
    for (const bad of [0, -5, 1001, 2.5, "20", null, true]) await assertFails(put({ ...base, cloudCallsPerLearnerPerDay: bad }));
  });
  it("accepts linkSharingBy staff or admins only", async () => {
    await assertSucceeds(put({ ...base, linkSharingBy: "staff" }));
    await assertSucceeds(put({ ...base, linkSharingBy: "admins" }));
    for (const bad of ["learners", "", "owner", 1, null]) await assertFails(put({ ...base, linkSharingBy: bad }));
  });
  it("refuses a policy missing a required switch, with a wrong type, or with an unknown key", async () => {
    await assertFails(put({ allowLinkSharing: true }));
    await assertFails(put({ ...base, deviceOnly: "yes" }));
    await assertFails(put({ ...base, cloudBudgetExhausted: false }));
    await assertFails(put("off"));
  });
  it("cannot be used to move ownership or change the plan in the same write", async () => {
    await assertFails(updateDoc(doc(admin(), "workspaces", W), { policy: { ...base, deviceOnly: true }, ownerUid: "adam" }));
    await assertFails(updateDoc(doc(admin(), "workspaces", W), { policy: { ...base, deviceOnly: true }, plan: "pro" }));
  });
});

describe("link sharing settings change what the rules allow", () => {
  const UIDS: Record<string, string> = { owner: "olive", admin: "adam", teacher: "tessa", learner: "lena" };
  const share = (actor: Actor, token = SHARE_NEW) => setDoc(doc(dbFor(actor), `shares/${token}`), shareData({ createdBy: UIDS[actor] }));
  const set = (policy: Record<string, unknown>) => updateDoc(doc(dbFor("owner"), "workspaces", W), { policy });

  it("by default (no linkSharingBy) a Teacher, an Admin and the Owner may share; a Learner may not", async () => {
    await assertSucceeds(share("teacher"));
    await assertSucceeds(share("admin", "ShareTokenByAdminAAAAAA"));
    await assertSucceeds(share("owner", "ShareTokenByOwnerAAAAAA"));
    await assertFails(share("learner", "ShareTokenByLearnerAAAAA"));
  });
  it("with linkSharingBy admins a Teacher is refused while the Owner and an Admin still may", async () => {
    await set({ ...base, linkSharingBy: "admins" });
    await assertFails(share("teacher"));
    await assertSucceeds(share("admin"));
    await assertSucceeds(share("owner", "ShareTokenByOwnerAAAAAA"));
    await assertFails(share("learner", "ShareTokenByLearnerAAAAA"));
  });
  it("with linkSharingBy staff a Teacher may share again", async () => {
    await set({ ...base, linkSharingBy: "admins" });
    await set({ ...base, linkSharingBy: "staff" });
    await assertSucceeds(share("teacher"));
  });
  it("with link sharing off nobody may share, whatever linkSharingBy says, and an existing link stops opening", async () => {
    await assertSucceeds(getDoc(doc(dbFor("other"), `shares/${SHARE}`)));
    await set({ allowLinkSharing: false, deviceOnly: false, linkSharingBy: "staff" });
    await assertFails(share("owner"));
    await assertFails(share("teacher"));
    await assertFails(getDoc(doc(dbFor("other"), `shares/${SHARE}`)));
  });
  it("device-only and a cloud limit do not change who may share", async () => {
    await set({ ...base, deviceOnly: true, cloudCallsPerLearnerPerDay: 3 });
    await assertSucceeds(share("teacher"));
  });
});
