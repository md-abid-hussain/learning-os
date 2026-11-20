import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc, Timestamp, updateDoc, writeBatch } from "firebase/firestore";

let env: RulesTestEnvironment;

const ALICE = "alice";
const BOB = "bob";
const db = (uid: string) => env.authenticatedContext(uid).firestore();
const anon = () => env.unauthenticatedContext().firestore();

const workspace = (ownerUid: string, over: Record<string, unknown> = {}) => ({
  name: "Personal",
  type: "personal",
  ownerUid,
  plan: "free",
  createdAt: serverTimestamp(),
  ...over,
});
const member = (over: Record<string, unknown> = {}) => ({ role: "owner", batchIds: [], joinedAt: serverTimestamp(), ...over });

/** The first-sign-in batch: personal workspace plus the owner's membership. */
function bootstrap(uid: string, ws: Record<string, unknown> = workspace(uid), mem: Record<string, unknown> = member(), wid = `p_${uid}`) {
  const firestore = db(uid);
  const batch = writeBatch(firestore);
  batch.set(doc(firestore, "workspaces", wid), ws);
  batch.set(doc(firestore, "workspaces", wid, "members", uid), mem);
  return batch.commit();
}

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-learning-os",
    firestore: { rules: readFileSync(resolve(__dirname, "../../firestore.rules"), "utf8") },
  });
});
afterAll(() => env.cleanup());
beforeEach(() => env.clearFirestore());

describe("personal workspace bootstrap", () => {
  it("lets a user create their own personal workspace with their owner membership", async () => {
    await assertSucceeds(bootstrap(ALICE));
  });

  it("refuses the workspace without the membership document", async () => {
    await assertFails(setDoc(doc(db(ALICE), "workspaces", `p_${ALICE}`), workspace(ALICE)));
  });

  it("refuses the membership without the workspace", async () => {
    await assertFails(setDoc(doc(db(ALICE), "workspaces", `p_${ALICE}`, "members", ALICE), member()));
  });

  it("refuses a workspace id that is not derived from the caller's uid", async () => {
    await assertFails(bootstrap(ALICE, workspace(ALICE), member(), "p_someone-else"));
    await assertFails(bootstrap(ALICE, workspace(ALICE), member(), "team-1"));
  });

  it("refuses to set another user as owner", async () => {
    await assertFails(bootstrap(ALICE, workspace(BOB)));
  });

  it("refuses any starting role other than owner of your own workspace", async () => {
    await assertFails(bootstrap(ALICE, workspace(ALICE), member({ role: "admin" })));
    await assertFails(bootstrap(ALICE, workspace(ALICE), member({ role: "superuser" })));
  });

  it("refuses a forged creation time", async () => {
    const past = Timestamp.fromDate(new Date("2020-01-01T00:00:00Z"));
    await assertFails(bootstrap(ALICE, workspace(ALICE, { createdAt: past })));
    await assertFails(bootstrap(ALICE, workspace(ALICE), member({ joinedAt: past })));
  });

  it("refuses wrong types, missing fields, extra fields and oversized names", async () => {
    await assertFails(bootstrap(ALICE, workspace(ALICE, { name: 42 })));
    await assertFails(bootstrap(ALICE, workspace(ALICE, { name: "" })));
    await assertFails(bootstrap(ALICE, workspace(ALICE, { name: "x".repeat(81) })));
    await assertFails(bootstrap(ALICE, workspace(ALICE, { extra: "field" })));
    await assertFails(bootstrap(ALICE, workspace(ALICE, { plan: "org" })));
    await assertFails(bootstrap(ALICE, workspace(ALICE, { type: "org" })));
    await assertFails(bootstrap(ALICE, workspace(ALICE), member({ isAdmin: true })));
    await assertFails(bootstrap(ALICE, workspace(ALICE), member({ batchIds: ["b1"] })));
    const { plan: _plan, ...withoutPlan } = workspace(ALICE);
    await assertFails(bootstrap(ALICE, withoutPlan));
  });

  it("refuses everything to a signed-out visitor", async () => {
    await assertFails(setDoc(doc(anon(), "workspaces", "p_x"), workspace("x")));
    await assertFails(getDoc(doc(anon(), "workspaces", `p_${ALICE}`)));
  });
});

describe("after bootstrap", () => {
  beforeEach(async () => {
    await bootstrap(ALICE);
    await bootstrap(BOB);
  });

  it("lets a member read their workspace and their own membership", async () => {
    await assertSucceeds(getDoc(doc(db(ALICE), "workspaces", `p_${ALICE}`)));
    await assertSucceeds(getDoc(doc(db(ALICE), "workspaces", `p_${ALICE}`, "members", ALICE)));
  });

  it("lets a user check for their own membership before it exists", async () => {
    await assertSucceeds(getDoc(doc(db("carol"), "workspaces", "p_carol", "members", "carol")));
  });

  it("hides one user's workspace and membership from another user", async () => {
    await assertFails(getDoc(doc(db(BOB), "workspaces", `p_${ALICE}`)));
    await assertFails(getDoc(doc(db(BOB), "workspaces", `p_${ALICE}`, "members", ALICE)));
  });

  it("stops a user adding themselves to someone else's workspace", async () => {
    await assertFails(setDoc(doc(db(BOB), "workspaces", `p_${ALICE}`, "members", BOB), member()));
    await assertFails(setDoc(doc(db(BOB), "workspaces", `p_${ALICE}`, "members", BOB), member({ role: "learner" })));
  });

  it("lets the owner rename the workspace, within limits", async () => {
    const ref = doc(db(ALICE), "workspaces", `p_${ALICE}`);
    await assertSucceeds(updateDoc(ref, { name: "My studies" }));
    await assertFails(updateDoc(ref, { name: "x".repeat(81) }));
    await assertFails(updateDoc(ref, { name: 7 }));
    await assertFails(updateDoc(ref, { extra: true }));
  });

  it("keeps ownership, type, plan and creation time fixed", async () => {
    const ref = doc(db(ALICE), "workspaces", `p_${ALICE}`);
    await assertFails(updateDoc(ref, { ownerUid: BOB }));
    await assertFails(updateDoc(ref, { type: "org" }));
    await assertFails(updateDoc(ref, { plan: "org" }));
    await assertFails(updateDoc(ref, { createdAt: serverTimestamp() }));
  });

  it("stops another user changing or deleting a workspace", async () => {
    const ref = doc(db(BOB), "workspaces", `p_${ALICE}`);
    await assertFails(updateDoc(ref, { name: "Taken over" }));
    await assertFails(deleteDoc(ref));
  });

  it("does not let anyone change or remove a role, including their own", async () => {
    const own = doc(db(ALICE), "workspaces", `p_${ALICE}`, "members", ALICE);
    await assertFails(updateDoc(own, { role: "learner" }));
    await assertFails(deleteDoc(own));
    await assertFails(deleteDoc(doc(db(ALICE), "workspaces", `p_${ALICE}`)));
  });

  it("denies collections and shapes that have no rules", async () => {
    // (users/{uid} has rules of its own now; see matrix.rules.test.ts and attacks.rules.test.ts.)
    await assertFails(setDoc(doc(db(ALICE), "users", ALICE), { name: "Alice" }));
    await assertFails(getDoc(doc(db(ALICE), "tests", "t1")));
    await assertFails(setDoc(doc(db(ALICE), "workspaces", `p_${ALICE}`, "packs", "p1"), { title: "x" }));
    await assertFails(getDoc(doc(db(ALICE), "shares", "token")));
  });
});
