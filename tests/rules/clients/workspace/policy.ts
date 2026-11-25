import { doc, getDoc, updateDoc, type Firestore } from "firebase/firestore";
import { DEFAULT_WORKSPACE_POLICY, MAX_CLOUD_CALLS_PER_DAY, WorkspacePolicySchema, type Role, type WorkspacePolicy } from "@learning-os/schema";

/*
 * Workspace policy (system design 3.1): what an Owner or Admin sets for everyone in a group or organisation workspace.
 * It lives in the `policy` field of the workspace document, which every member can read and only Owner and Admin can write
 * (the rules say so). Relative imports only, so the emulator tests in tests/rules can load this file.
 *
 * What it changes, and where:
 *  - deviceOnly: the Kernel's `policyDeviceOnly`, so no task in this workspace goes to the cloud.
 *  - cloudCallsPerLearnerPerDay: feeds the Kernel's `cloudBudgetExhausted`. Advisory: each device counts its own learner's
 *    cloud runs, so it is a guardrail against surprise use, not a hard cap (a person can use more than one device).
 *  - allowLinkSharing and linkSharingBy: enforced by the rules on `shares/{token}`.
 */

export type { WorkspacePolicy };
export { DEFAULT_WORKSPACE_POLICY, MAX_CLOUD_CALLS_PER_DAY };

/** Read whatever the workspace holds, tolerating anything: a missing or bad `policy` means the defaults. */
export function normalizePolicy(raw: unknown): WorkspacePolicy {
  const parsed = WorkspacePolicySchema.safeParse(raw);
  return parsed.success ? parsed.data : { ...DEFAULT_WORKSPACE_POLICY };
}

/** Who may share by link under this policy. */
export const linkSharingBy = (policy: WorkspacePolicy): "staff" | "admins" => policy.linkSharingBy ?? "staff";

/**
 * Whether this person has used their allowance of cloud runs for today. The limit is per learner, so it applies to Learners;
 * Teachers, Admins and Owners build packs and are not held to it. Advisory (see above).
 */
export function cloudLimitReached(policy: WorkspacePolicy, role: Role, cloudRunsToday: number): boolean {
  const limit = policy.cloudCallsPerLearnerPerDay;
  if (limit === undefined || role !== "learner") return false;
  return cloudRunsToday >= limit;
}

/** Cloud runs left today for a Learner under a limit, or null when no limit applies to this person. */
export function cloudRunsLeft(policy: WorkspacePolicy, role: Role, cloudRunsToday: number): number | null {
  const limit = policy.cloudCallsPerLearnerPerDay;
  if (limit === undefined || role !== "learner") return null;
  return Math.max(0, limit - cloudRunsToday);
}

export async function readWorkspacePolicy(db: Firestore, workspaceId: string): Promise<WorkspacePolicy> {
  const snap = await getDoc(doc(db, "workspaces", workspaceId));
  return normalizePolicy(snap.get("policy"));
}

/**
 * Save the policy. The rules accept this only from an Owner or Admin; anyone else gets `permission-denied`. Optional fields that
 * are off are left out of the document rather than stored empty.
 */
export function saveWorkspacePolicy(db: Firestore, workspaceId: string, policy: WorkspacePolicy): Promise<void> {
  const clean: WorkspacePolicy = { allowLinkSharing: policy.allowLinkSharing, deviceOnly: policy.deviceOnly };
  if (policy.cloudCallsPerLearnerPerDay !== undefined) clean.cloudCallsPerLearnerPerDay = policy.cloudCallsPerLearnerPerDay;
  if (policy.allowLinkSharing && policy.linkSharingBy) clean.linkSharingBy = policy.linkSharingBy;
  return updateDoc(doc(db, "workspaces", workspaceId), { policy: clean });
}
