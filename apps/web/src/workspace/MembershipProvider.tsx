import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useAuth } from "@/auth/AuthProvider";
import { getServices } from "@/firebase";
import { GroupError, listMyGroups, type Membership } from "./groups";
import { forgetGroups, readRememberedGroups, rememberGroups } from "./remember";

interface Memberships {
  /** The group and organisation workspaces the person belongs to. The Personal one comes from sign-in. */
  groups: Membership[];
  status: "loading" | "ready" | "error";
  reload(): void;
}

const MembershipContext = createContext<Memberships>({ groups: [], status: "ready", reload() {} });
export const useMemberships = (): Memberships => useContext(MembershipContext);

/**
 * "My workspaces" for the whole signed-in app: one collection-group read when someone signs in, and again after they create
 * or join a workspace. A guest has only their Personal workspace (the rules keep guests out of groups), so nothing is read for them.
 */
export function MembershipProvider({ children }: { children: ReactNode }) {
  const { user, status: auth } = useAuth();
  const [state, setState] = useState<{ uid: string | null; groups: Membership[]; status: Memberships["status"] }>({ uid: null, groups: [], status: "loading" });
  const [tick, setTick] = useState(0);
  const uid = auth === "signed-in" && user && !user.isAnonymous ? user.uid : null;

  useEffect(() => {
    const services = getServices();
    if (!uid || !services) {
      setState({ uid, groups: [], status: "ready" });
      return;
    }
    let alive = true;
    const cached = readRememberedGroups(uid);
    setState((current) => {
      // A reload asked to wait, so a workspace just created is not reported as missing from the old list.
      if (current.uid === uid && current.status === "loading") return current;
      return cached ? { uid, groups: cached, status: "ready" } : { uid, groups: [], status: "loading" };
    });
    listMyGroups(services.db, uid).then(
      (groups) => {
        if (!alive) return;
        rememberGroups(uid, groups);
        setState({ uid, groups, status: "ready" });
      },
      (error) => {
        if (!alive) return;
        const denied = error instanceof GroupError && error.code === "denied";
        if (denied) forgetGroups(uid);
        setState((s) => ({ uid, groups: denied || s.uid !== uid ? [] : s.groups, status: "error" }));
      },
    );
    return () => {
      alive = false;
    };
  }, [uid, tick]);

  // Retry when the connection returns after a failed read.
  useEffect(() => {
    if (state.status !== "error") return;
    const retry = () => setTick((n) => n + 1);
    addEventListener("online", retry);
    return () => removeEventListener("online", retry);
  }, [state.status]);

  // A reload shows "loading" first, so a workspace just created or joined is waited for rather than shown as "No access".
  const reload = useCallback(() => (setState((s) => ({ ...s, status: "loading" })), setTick((n) => n + 1)), []);
  // For the one render between a sign-in change and its read, nothing of the previous person's is shown.
  const value = useMemo<Memberships>(() => (state.uid === uid ? { groups: state.groups, status: state.status, reload } : { groups: [], status: uid ? "loading" : "ready", reload }), [state, uid, reload]);
  return <MembershipContext value={value}>{children}</MembershipContext>;
}
