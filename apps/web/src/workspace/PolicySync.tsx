import { useEffect } from "react";
import { getServices } from "@/firebase";
import { useWorkspace } from "@/shell/WorkspaceContext";
import { readWorkspacePolicy } from "./policy";
import { followWorkspace, policyReadFailed, setWorkspacePolicy } from "./policyStore";

/** How often a signed-in tab asks the workspace for its policy again, besides when it regains focus or the connection. */
const REFRESH_MS = 5 * 60_000;

/**
 * Keeps the policy store in step with the workspace document of the workspace being worked in. Mounted once in the shell.
 * Renders nothing. A Personal workspace has no policy to read. When a read fails the last policy kept on this device stays in force.
 */
export function PolicySync() {
  const { workspace } = useWorkspace();
  const { id, role, type } = workspace;
  const personal = type === "personal";

  useEffect(() => {
    followWorkspace(id, role, personal);
    const db = getServices()?.db;
    if (personal || !db) return;
    let alive = true;
    const read = () =>
      readWorkspacePolicy(db, id).then(
        (policy) => alive && setWorkspacePolicy(id, policy),
        () => alive && policyReadFailed(id),
      );
    void read();
    const timer = setInterval(() => void read(), REFRESH_MS);
    const onVisible = () => document.visibilityState === "visible" && void read();
    addEventListener("online", read);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      clearInterval(timer);
      removeEventListener("online", read);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [id, role, personal]);

  return null;
}
