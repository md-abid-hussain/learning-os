import { doc, getDoc, serverTimestamp, writeBatch, type Firestore } from "firebase/firestore";
import type { User } from "firebase/auth";
import { personalWorkspaceId, type Member, type Role, type Workspace } from "@learning-os/schema";

export interface WorkspaceSummary {
  id: string;
  name: string;
  type: Workspace["type"];
  role: Role;
}

/**
 * Every account owns one personal workspace. It is created on first sign-in, in one batch with
 * the owner's membership document, so the security rules can check both together.
 */
export async function ensurePersonalWorkspace(db: Firestore, user: User): Promise<WorkspaceSummary> {
  const id = personalWorkspaceId(user.uid);
  const workspaceRef = doc(db, "workspaces", id);
  const memberRef = doc(db, "workspaces", id, "members", user.uid);

  const existing = await getDoc(memberRef);
  if (existing.exists()) {
    const snapshot = await getDoc(workspaceRef);
    const data = snapshot.data() as Pick<Workspace, "name"> | undefined;
    return { id, name: data?.name ?? "Personal", type: "personal", role: (existing.data() as Pick<Member, "role">).role };
  }

  // Timestamps are set by the server: the security rules require them to equal the request time.
  const batch = writeBatch(db);
  batch.set(workspaceRef, { name: "Personal", type: "personal", ownerUid: user.uid, plan: "free", createdAt: serverTimestamp() });
  batch.set(memberRef, { role: "owner", batchIds: [], joinedAt: serverTimestamp() });
  await batch.commit();
  return { id, name: "Personal", type: "personal", role: "owner" };
}
