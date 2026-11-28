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
import type { WorkspaceSummary } from "./types";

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
