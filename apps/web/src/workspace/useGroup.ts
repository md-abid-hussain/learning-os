import type { Firestore } from "firebase/firestore";
import type { Role } from "@learning-os/schema";
import { useAuth } from "@/auth/AuthProvider";
import { getServices } from "@/firebase";
import { useWorkspace } from "@/shell/WorkspaceContext";
import type { Person } from "./groups";
import { useMemberships } from "./MembershipProvider";

/** What the workspace screens need to talk to the server as the signed-in person: the database, who they are, and their own batches. */
export function useGroup(): { db: Firestore | null; person: Person; workspace: { id: string; name: string; role: Role }; myBatchIds: string[] } {
  const { user } = useAuth();
  const { workspace } = useWorkspace();
  const { groups } = useMemberships();
  return {
    db: getServices()?.db ?? null,
    person: { uid: user?.uid ?? "", displayName: user?.displayName, isAnonymous: user?.isAnonymous },
    workspace: { id: workspace.id, name: workspace.name, role: workspace.role },
    myBatchIds: groups.find((g) => g.id === workspace.id)?.batchIds ?? [],
  };
}

/** The roles a person may give with an invite, by their own role (the rules enforce the same). */
export const INVITE_ROLES_FOR: Record<Role, ("admin" | "teacher" | "learner")[]> = {
  owner: ["learner", "teacher", "admin"],
  admin: ["learner", "teacher"],
  teacher: ["learner"],
  learner: [],
};

export const ROLE_LABEL: Record<Role, string> = { owner: "Owner", admin: "Admin", teacher: "Teacher", learner: "Learner" };
