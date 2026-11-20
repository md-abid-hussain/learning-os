import { z } from "zod";

/** The four workspace roles, lowest to highest privilege is learner → owner. */
export const ROLES = ["owner", "admin", "teacher", "learner"] as const;
export const RoleSchema = z.enum(ROLES);
export type Role = z.infer<typeof RoleSchema>;

export const WORKSPACE_TYPES = ["personal", "group", "org"] as const;
export const WorkspaceTypeSchema = z.enum(WORKSPACE_TYPES);
export type WorkspaceType = z.infer<typeof WorkspaceTypeSchema>;

const RANK: Record<Role, number> = { learner: 0, teacher: 1, admin: 2, owner: 3 };

/** True when `role` has at least the privileges of `min`. */
export function hasAtLeast(role: Role, min: Role): boolean {
  return RANK[role] >= RANK[min];
}

/** @deprecated Older, looser shape (numeric times, other plans). Use `WorkspaceDocSchema` from docs.ts, which matches the security rules. */
export const WorkspaceSchema = z.object({
  name: z.string().min(1).max(80),
  type: WorkspaceTypeSchema,
  ownerUid: z.string().min(1),
  plan: z.enum(["free", "team", "org"]).default("free"),
  createdAt: z.number().int().nonnegative(),
});
export type Workspace = z.infer<typeof WorkspaceSchema>;

/** @deprecated Older, looser shape (numeric times). Use `MemberDocSchema` from docs.ts, which matches the security rules. */
export const MemberSchema = z.object({
  role: RoleSchema,
  batchIds: z.array(z.string()).default([]),
  joinedAt: z.number().int().nonnegative(),
  inviteCode: z.string().optional(),
});
export type Member = z.infer<typeof MemberSchema>;

/** Deterministic id of a user's personal workspace. */
export function personalWorkspaceId(uid: string): string {
  return `p_${uid}`;
}
