import {
  Timestamp,
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  getDoc,
  increment,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
} from "firebase/firestore";
import { newToken, newWorkspaceId, personalWorkspaceId, type Role } from "@learning-os/schema";

export interface WorkspaceSummary {
  id: string;
  name: string;
  type: "personal" | "group" | "org";
  role: Role;
}

/*
 * Group and organisation workspaces: create one, list the ones a person belongs to, invites, joining, members and batches.
 * Every call is one the security rules allow for the caller's role, written the way the rules ask (system design 3.1 and
 * the data-layer hand-over). Relative imports only, so the emulator tests in tests/rules can load this file. Nothing here
 * shows text to a person: failures are `GroupError`s with a stable code, and the screens say it.
 */

export type GroupErrorCode =
  | "offline" // no connection, or the server did not answer
  | "denied" // the rules refused (a guest, a role that may not do this, an invite whose creator lost authority)
  | "invalid" // the link is not an invite of this workspace
  | "expired"
  | "used-up"
  | "guest"; // guests cannot create or join workspaces

export class GroupError extends Error {
  constructor(readonly code: GroupErrorCode, options?: { cause?: unknown }) {
    super(`Workspace action failed (${code}).`, options);
    this.name = "GroupError";
  }
}

const TIMEOUT_MS = 15_000;
const codeOf = (error: unknown): string | undefined => (typeof error === "object" && error !== null ? (error as { code?: string }).code : undefined);

function wrap(error: unknown): GroupError {
  if (error instanceof GroupError) return error;
  return new GroupError(codeOf(error) === "permission-denied" ? "denied" : "offline", { cause: error });
}

/** The SDK waits a long time on a dead connection; a person should not. */
function bounded<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new GroupError("offline")), TIMEOUT_MS);
  });
  return Promise.race([work, deadline]).finally(() => clearTimeout(timer));
}
const run = async <T>(work: () => Promise<T>): Promise<T> => {
  try {
    return await bounded(work());
  } catch (error) {
    throw wrap(error);
  }
};

export interface Person {
  uid: string;
  /** The name shown to the people in the workspace. Never an email address. */
  displayName?: string | null;
  isAnonymous?: boolean;
}

/** A workspace the person belongs to, with their batches. */
export interface Membership extends WorkspaceSummary {
  batchIds: string[];
}

/** What to call a member who has no name on record. */
export const memberLabel = (name: string | null | undefined): string => (name ?? "").trim() || "Member";

const cleanName = (name: string | null | undefined): string | undefined => {
  const trimmed = (name ?? "").trim().slice(0, 80);
  return trimmed || undefined;
};

// ---------------------------------------------------------------- my workspaces and creating one

/**
 * The group and organisation workspaces a person belongs to: the collection-group query on `members` where `uid` is
 * theirs (each result is their own membership), then each workspace's name. A closed workspace is left out.
 */
export function listMyGroups(db: Firestore, uid: string): Promise<Membership[]> {
  return run(async () => {
    const mine = await getDocsFromServer(query(collectionGroup(db, "members"), where("uid", "==", uid)));
    const found = await Promise.all(
      mine.docs.map(async (member): Promise<Membership | null> => {
        const workspaceRef = member.ref.parent.parent;
        if (!workspaceRef || workspaceRef.id === personalWorkspaceId(uid)) return null;
        // A workspace that was closed by its Owner no longer counts: reading it is refused or it carries `closedAt`.
        const workspace = await getDoc(workspaceRef).catch(() => null);
        if (!workspace?.exists() || workspace.get("closedAt")) return null;
        const type = workspace.get("type") as WorkspaceSummary["type"];
        if (type === "personal") return null;
        return { id: workspaceRef.id, name: String(workspace.get("name")), type, role: member.get("role") as Role, batchIds: (member.get("batchIds") as string[] | undefined) ?? [] };
      }),
    );
    return found.filter((m): m is Membership => m !== null).sort((a, b) => a.name.localeCompare(b.name));
  });
}

/** "Create a workspace": the workspace and the creator's owner membership in one batch, as the rules require. */
export function createGroupWorkspace(db: Firestore, person: Person, name: string, type: "group" | "org" = "group"): Promise<Membership> {
  if (person.isAnonymous) return Promise.reject(new GroupError("guest"));
  const clean = name.trim().slice(0, 80);
  if (!clean) return Promise.reject(new GroupError("invalid"));
  return run(async () => {
    const id = newWorkspaceId();
    const batch = writeBatch(db);
    batch.set(doc(db, "workspaces", id), { name: clean, type, ownerUid: person.uid, plan: "free", createdAt: serverTimestamp() });
    batch.set(doc(db, "workspaces", id, "members", person.uid), {
      role: "owner",
      batchIds: [],
      joinedAt: serverTimestamp(),
      uid: person.uid,
      ...(cleanName(person.displayName) ? { displayName: cleanName(person.displayName) } : {}),
    });
    await batch.commit();
    return { id, name: clean, type, role: "owner", batchIds: [] };
  });
}

// ---------------------------------------------------------------- invite links

/** An invite link names the workspace and the code together: `/join/<workspace>.<code>`. The code is the capability. */
export const inviteToken = (workspaceId: string, code: string) => `${workspaceId}.${code}`;

/** Read an invite link, a bare token or pasted text. Null when it is not an invite link. */
export function parseInvite(input: string): { workspaceId: string; code: string } | null {
  const text = input.trim();
  if (!text) return null;
  let token = text;
  const at = text.search(/\/join\//);
  if (at >= 0) token = text.slice(at + "/join/".length).split(/[?#]/)[0]!.replace(/\/+$/, "");
  const match = /^([A-Za-z0-9_-]{16,64})\.([A-Za-z0-9_-]{22,64})$/.exec(token);
  return match ? { workspaceId: match[1]!, code: match[2]! } : null;
}

export interface InviteView {
  workspaceName: string;
  role: "admin" | "teacher" | "learner";
  batchIds: string[];
  expiresAt: number;
  maxUses: number;
  uses: number;
  disabled: boolean;
}

const asInvite = (d: { get(field: string): unknown }): InviteView => ({
  workspaceName: String(d.get("workspaceName") ?? ""),
  role: d.get("role") as InviteView["role"],
  batchIds: (d.get("batchIds") as string[] | undefined) ?? [],
  expiresAt: (d.get("expiresAt") as Timestamp | undefined)?.toMillis() ?? 0,
  maxUses: Number(d.get("maxUses") ?? 1),
  uses: Number(d.get("uses") ?? 0),
  disabled: d.get("disabled") === true,
});

/** What an invite link points at, or null when there is no such invite. The code is the capability: there is no listing. */
export function readInvite(db: Firestore, workspaceId: string, code: string): Promise<InviteView | null> {
  return run(async () => {
    const snap = await getDocFromServer(doc(db, "workspaces", workspaceId, "invites", code)).catch((error) => {
      // Not found and refused read the same to the person: a link that does not lead to an invite.
      if (codeOf(error) === "permission-denied") return null;
      throw error;
    });
    return snap?.exists() ? asInvite(snap) : null;
  });
}

/** Why an invite cannot be used, in the order the screen checks them. Null when it can. */
export function inviteProblem(invite: InviteView, now: number): "invalid" | "expired" | "used-up" | null {
  if (invite.disabled) return "invalid";
  if (invite.expiresAt <= now) return "expired";
  if (invite.uses >= invite.maxUses) return "used-up";
  return null;
}

/**
 * Join with an invite: one batch with the member document (role and batches copied from the invite, `uid`, `inviteCode`)
 * and the invite's use count plus one. "already" when the person is in the workspace; nothing is written then.
 */
export function joinWithInvite(db: Firestore, person: Person, workspaceId: string, code: string): Promise<"joined" | "already"> {
  if (person.isAnonymous) return Promise.reject(new GroupError("guest"));
  return run(async () => {
    const memberRef = doc(db, "workspaces", workspaceId, "members", person.uid);
    if ((await getDocFromServer(memberRef)).exists()) return "already" as const;
    const inviteRef = doc(db, "workspaces", workspaceId, "invites", code);
    const snap = await getDocFromServer(inviteRef);
    if (!snap.exists()) throw new GroupError("invalid");
    const invite = asInvite(snap);
    const problem = inviteProblem(invite, Date.now());
    if (problem) throw new GroupError(problem);
    const batch = writeBatch(db);
    batch.set(memberRef, {
      role: invite.role,
      batchIds: invite.batchIds,
      joinedAt: serverTimestamp(),
      uid: person.uid,
      inviteCode: code,
      ...(cleanName(person.displayName) ? { displayName: cleanName(person.displayName) } : {}),
    });
    // Added on the server, not computed from what was read: thirty people scanning one QR code at once each read the same count.
    batch.update(inviteRef, { uses: increment(1) });
    await batch.commit();
    return "joined" as const;
  });
}

export interface NewInvite {
  role: "admin" | "teacher" | "learner";
  batchIds: string[];
  /** A learner invite can be used by many people; admin and teacher invites are single use (the rules insist). */
  maxUses: number;
  days: number;
}

export interface InviteRow extends InviteView {
  code: string;
  createdBy: string;
}

/** Create an invite. Who may issue which role and batches is the rules' business; a refusal comes back as `denied`. */
export function createInvite(db: Firestore, person: Person, workspace: { id: string; name: string }, invite: NewInvite): Promise<string> {
  return run(async () => {
    const code = newToken();
    const days = Math.min(90, Math.max(1, Math.floor(invite.days)));
    await setDoc(doc(db, "workspaces", workspace.id, "invites", code), {
      role: invite.role,
      batchIds: invite.batchIds.slice(0, 20),
      expiresAt: Timestamp.fromMillis(Date.now() + days * 86_400_000 - 10 * 60_000),
      maxUses: invite.role === "learner" ? Math.min(1000, Math.max(1, Math.floor(invite.maxUses))) : 1,
      uses: 0,
      disabled: false,
      createdBy: person.uid,
      createdAt: serverTimestamp(),
      workspaceName: workspace.name,
    });
    return code;
  });
}

/**
 * The invites the caller may list. The rules judge a list by its query, so each role asks for exactly what it may see:
 * the Owner everything, an Admin only teacher and learner invites, a Teacher only their own learner invites.
 */
export function listInvites(db: Firestore, workspaceId: string, me: { uid: string; role: Role }): Promise<InviteRow[]> {
  return run(async () => {
    const invites = collection(db, "workspaces", workspaceId, "invites");
    const q =
      me.role === "owner"
        ? query(invites)
        : me.role === "admin"
          ? query(invites, where("role", "in", ["teacher", "learner"]))
          : query(invites, where("role", "==", "learner"), where("createdBy", "==", me.uid));
    const snap = await getDocsFromServer(q);
    return snap.docs.map((d) => ({ ...asInvite(d), code: d.id, createdBy: String(d.get("createdBy")) })).sort((a, b) => b.expiresAt - a.expiresAt);
  });
}

export const setInviteDisabled = (db: Firestore, workspaceId: string, code: string, disabled: boolean) =>
  run(() => updateDoc(doc(db, "workspaces", workspaceId, "invites", code), { disabled }));

// ---------------------------------------------------------------- members

export interface MemberRow {
  uid: string;
  role: Role;
  batchIds: string[];
  displayName?: string;
  joinedAt: number | null;
}

/** Every member of the workspace (staff only). */
export function listMembers(db: Firestore, workspaceId: string): Promise<MemberRow[]> {
  return run(async () => {
    const snap = await getDocs(collection(db, "workspaces", workspaceId, "members"));
    return snap.docs
      .map((d): MemberRow => ({
        uid: d.id,
        role: d.get("role") as Role,
        batchIds: (d.get("batchIds") as string[] | undefined) ?? [],
        displayName: d.get("displayName") as string | undefined,
        joinedAt: (d.get("joinedAt") as Timestamp | undefined)?.toMillis() ?? null,
      }))
      .sort((a, b) => (a.displayName ?? "~").localeCompare(b.displayName ?? "~") || a.uid.localeCompare(b.uid));
  });
}

/** Change someone's role or batches. The Owner may change any non-owner; an Admin only between Teacher and Learner. */
export const updateMember = (db: Firestore, workspaceId: string, uid: string, change: { role: Role; batchIds: string[] }) =>
  run(() => updateDoc(doc(db, "workspaces", workspaceId, "members", uid), { role: change.role, batchIds: change.batchIds.slice(0, 20) }));

/**
 * Remove someone. The same batch writes a removal marker, so they cannot join again with a link that is still valid until an
 * Owner or Admin clears the marker (`allowRejoin`).
 */
export const removeMember = (db: Firestore, workspaceId: string, uid: string) =>
  run(() => {
    const batch = writeBatch(db);
    batch.delete(doc(db, "workspaces", workspaceId, "members", uid));
    batch.set(doc(db, "workspaces", workspaceId, "removed", uid), { removedAt: serverTimestamp() });
    return batch.commit();
  });

/** Let someone who was removed join again (Owner or Admin). They still need a valid invite. */
export const allowRejoin = (db: Firestore, workspaceId: string, uid: string) => run(() => deleteDoc(doc(db, "workspaces", workspaceId, "removed", uid)));

/** Leave a workspace you belong to. The Owner cannot: transfer ownership or close the workspace instead. */
export const leaveWorkspace = (db: Firestore, workspaceId: string, uid: string) => run(() => deleteDoc(doc(db, "workspaces", workspaceId, "members", uid)));

// ---------------------------------------------------------------- batches

export interface BatchRow {
  id: string;
  name: string;
  createdAt: number | null;
}

/** Batches the caller may read: staff all of them, a learner their own (a learner lists none; they read by id). */
export function listBatches(db: Firestore, workspaceId: string): Promise<BatchRow[]> {
  return run(async () => {
    const snap = await getDocs(collection(db, "workspaces", workspaceId, "batches"));
    return snap.docs
      .map((d): BatchRow => ({ id: d.id, name: String(d.get("name")), createdAt: (d.get("createdAt") as Timestamp | undefined)?.toMillis() ?? null }))
      .sort((a, b) => a.name.localeCompare(b.name));
  });
}

export function createBatch(db: Firestore, person: Person, workspaceId: string, name: string): Promise<BatchRow> {
  const clean = name.trim().slice(0, 80);
  if (!clean) return Promise.reject(new GroupError("invalid"));
  const id = newToken().slice(0, 12);
  return run(async () => {
    await setDoc(doc(db, "workspaces", workspaceId, "batches", id), { name: clean, courseIds: [], createdBy: person.uid, createdAt: serverTimestamp() });
    return { id, name: clean, createdAt: Date.now() };
  });
}

export const renameBatch = (db: Firestore, workspaceId: string, id: string, name: string) =>
  run(() => updateDoc(doc(db, "workspaces", workspaceId, "batches", id), { name: name.trim().slice(0, 80) }));

export const deleteBatch = (db: Firestore, workspaceId: string, id: string) => run(() => deleteDoc(doc(db, "workspaces", workspaceId, "batches", id)));

/** Whether the person already belongs to the workspace (a person may always read their own membership document). */
export const isMemberOf = (db: Firestore, workspaceId: string, uid: string): Promise<boolean> =>
  run(async () => (await getDocFromServer(doc(db, "workspaces", workspaceId, "members", uid))).exists());
