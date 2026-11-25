import { useEffect } from "react";
import { useAuth } from "@/auth/AuthProvider";
import { getServices } from "@/auth/firebase";
import { useClasses } from "./classes";
import { readWorkspacePolicy } from "./policy";
import { setCloudRunListener, setPolicyProvider } from "@/kernel/runtime";
import { adoptCachedPolicy, kernelPolicy, noteCloudRun, setClassPolicy, setPolicyOwner } from "./policyStore";

/** How often a signed-in tab asks each class for its policy again, besides when it regains focus or the connection. */
const REFRESH_MS = 5 * 60_000;

/**
 * Keeps the policy store in step with the policies of the classes this person belongs to. Mounted once in the shell; renders
 * nothing. When a read fails, the policy last kept on this device stays in force.
 */
export function ClassPolicySync() {
  const { user } = useAuth();
  const { classes } = useClasses();
  const uid = user && !user.isAnonymous ? user.uid : null;
  const key = classes.map((c) => `${c.id}:${c.role}`).join(",");

  // The Kernel reads the policy of the class being worked on on every call.
  useEffect(() => {
    setPolicyProvider(() => kernelPolicy());
    setCloudRunListener(() => noteCloudRun());
    return () => {
      setPolicyProvider(null);
      setCloudRunListener(null);
    };
  }, []);

  useEffect(() => {
    setPolicyOwner(uid);
  }, [uid]);

  useEffect(() => {
    const db = getServices()?.db;
    if (!uid || !db) return;
    for (const c of classes) adoptCachedPolicy(c.id, c.role);
    let alive = true;
    const read = () => {
      for (const c of classes) void readWorkspacePolicy(db, c.id).then((policy) => alive && setClassPolicy(c.id, c.role, policy), () => undefined);
    };
    read();
    const timer = setInterval(read, REFRESH_MS);
    const onVisible = () => document.visibilityState === "visible" && read();
    addEventListener("online", read);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      clearInterval(timer);
      removeEventListener("online", read);
      document.removeEventListener("visibilitychange", onVisible);
    };
    // `key` stands for the class list (ids and roles).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, key]);

  return null;
}
