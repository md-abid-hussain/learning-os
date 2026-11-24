import type { Role, Workspace } from "@learning-os/schema";

/** The workspace the person is working in: Personal (always), or a group or organisation they belong to. */
export interface WorkspaceSummary {
  id: string;
  name: string;
  type: Workspace["type"];
  role: Role;
}
