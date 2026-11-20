import { doc, getDoc, serverTimestamp, writeBatch, type Firestore } from "firebase/firestore";
import type { User } from "firebase/auth";
import { personalWorkspaceId, type Member, type Role, type Workspace } from "@learning-os/schema";

export interface WorkspaceSummary {
  id: string;
  name: string;
  type: Workspace["type"];
  role: Role;
}

/** Why the workspace could not be opened. The person sees a fixed sentence, never the SDK's text. */
export class WorkspaceOpenError extends Error {
  constructor(
    readonly reason: "denied" | "unreachable",
    options?: { cause?: unknown },
  ) {
    super(`Could not open the workspace (${reason}).`, options);
    this.name = "WorkspaceOpenError";
  }
}

/** The SDK waits a long time before it gives up on an unreachable server; a person should not. */
export const WORKSPACE_DEADLINE_MS = 6_000;

function failure(error: unknown): WorkspaceOpenError {
  const code = (error as { code?: string } | null)?.code;
  return new WorkspaceOpenError(code === "permission-denied" ? "denied" : "unreachable", { cause: error });
}

/** Open the person's personal workspace, or fail fast with a `WorkspaceOpenError`. */
export async function openPersonalWorkspace(db: Firestore, user: User, deadlineMs = WORKSPACE_DEADLINE_MS): Promise<WorkspaceSummary> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new WorkspaceOpenError("unreachable")), deadlineMs);
  });
  try {
    return await Promise.race([ensurePersonalWorkspace(db, user), deadline]);
  } catch (error) {
    throw error instanceof WorkspaceOpenError ? error : failure(error);
  } finally {
    clearTimeout(timer);
  }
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
