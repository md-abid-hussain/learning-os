import { onAuthStateChanged, signInAnonymously, type User } from "firebase/auth";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { getServices, isConfigured } from "./firebase";
import { clearSessionState, refreshDeviceStatus, setSessionOwner } from "@/kernel/runtime";

export type AuthStatus = "unconfigured" | "loading" | "ready" | "error";

export interface AuthApi {
  status: AuthStatus;
  user: User | null;
  /** True for an anonymous (guest) user. */
  isGuest: boolean;
  error: string | null;
}

const AuthContext = createContext<AuthApi | null>(null);

/**
 * Guest sign-in on first open, so the first screen is never an empty "sign in" wall. A guest has a real uid, so rules and
 * sync work; upgrading a guest to a Google account reuses the same flow as apps/web and is a later package.
 * Without Firebase configuration (`.env.local` missing) the app still runs locally and `status` is "unconfigured".
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>(isConfigured ? "loading" : "unconfigured");
  const [user, setUser] = useState<User | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const services = getServices();
    if (!services) return;
    const { auth } = services;
    let signingIn = false;
    return onAuthStateChanged(auth, (u) => {
      if (u) {
        setSessionOwner(u.uid);
        void refreshDeviceStatus();
        setUser(u);
        setStatus("ready");
        return;
      }
      clearSessionState();
      setUser(null);
      if (signingIn) return;
      signingIn = true;
      signInAnonymously(auth).catch((e: unknown) => {
        signingIn = false;
        setError(e instanceof Error ? e.message : "Could not start a guest session.");
        setStatus("error");
      });
    });
  }, []);

  const value = useMemo<AuthApi>(() => ({ status, user, isGuest: Boolean(user?.isAnonymous), error }), [status, user, error]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthApi {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
