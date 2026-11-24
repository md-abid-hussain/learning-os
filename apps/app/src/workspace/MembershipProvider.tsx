import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useAuth } from "@/auth/AuthProvider";
import { getServices } from "@/auth/firebase";
import { GroupError, listMyGroups, type Membership } from "./groups";
import { forgetGroups, readRememberedGroups, rememberGroups } from "./remember";

interface Memberships {
  /** The group and organisation workspaces the person belongs to. Personal is always theirs and is not listed. */
  groups: Membership[];
  status: "loading" | "ready" | "error";
  reload(): void;
}

const MembershipContext = createContext<Memberships>({ groups: [], status: "ready", reload() {} });
export const useMemberships = (): Memberships => useContext(MembershipContext);

/**
 * "My workspaces" for the whole signed-in app: one collection-group read when someone signs in, and again after they create
 * or join one. A guest has only Personal (the rules keep guests out of groups), so nothing is read for them. The last list is
 * kept per person so the switcher is there before the network answers.
 */
export function MembershipProvider({ children }: { children: ReactNode }) {
  const { user, status: auth, isGuest } = useAuth();
  const uid = auth === "ready" && user && !isGuest ? user.uid : null;
  const [state, setState] = useState<{ uid: string | null; groups: Membership[]; status: Memberships["status"] }>({ uid: null, groups: [], status: "loading" });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const services = getServices();
    if (!uid || !services) {
      setState({ uid, groups: [], status: "ready" });
      return;
    }
    let alive = true;
    const cached = readRememberedGroups(uid);
    setState((current) => (current.uid === uid && current.status === "loading" ? current : cached ? { uid, groups: cached, status: "loading" } : { uid, groups: [], status: "loading" }));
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

  const reload = useCallback(() => setTick((n) => n + 1), []);
  // For the one render between a change of person and its read, nothing of the previous person's is shown.
  const value = useMemo<Memberships>(() => (state.uid === uid ? { groups: state.groups, status: state.status, reload } : { groups: [], status: uid ? "loading" : "ready", reload }), [state, uid, reload]);
  return <MembershipContext value={value}>{children}</MembershipContext>;
}
