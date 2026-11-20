import { createContext, useContext } from "react";
import type { WorkspaceSummary } from "@/workspace/bootstrap";
import type { Dock, DockKind } from "./nav";

export interface WorkspaceState {
  workspace: WorkspaceSummary;
  workspaces: WorkspaceSummary[];
  kind: DockKind;
  dock: Dock;
  /** Owners and Admins see the extra rows in the trace drawer and the admin apps in the Dock. */
  admin: boolean;
  /** The person's own Personal workspace: where "Add your own notes" goes from any workspace. */
  personalId: string;
}

export const WorkspaceContext = createContext<WorkspaceState | null>(null);

export function useWorkspace(): WorkspaceState {
  const value = useContext(WorkspaceContext);
  if (!value) throw new Error("useWorkspace must be used inside the app shell");
  return value;
}
