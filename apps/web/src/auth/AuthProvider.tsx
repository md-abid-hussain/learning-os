import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  GoogleAuthProvider,
  linkWithPopup,
  onAuthStateChanged,
  signInAnonymously,
  signInWithPopup,
  signOut,
  type User,
} from "firebase/auth";
import { getServices } from "../firebase";
import { ensurePersonalWorkspace, type WorkspaceSummary } from "../workspace/bootstrap";

interface AuthState {
  status: "loading" | "signed-out" | "signed-in";
  user: User | null;
  workspace: WorkspaceSummary | null;
  /** Set when the personal workspace could not be created or read (for example rules not deployed yet). */
  workspaceError: string | null;
  signInWithGoogle(): Promise<void>;
  continueAsGuest(): Promise<void>;
  /** Turn a guest into a full account and keep everything they did. */
  upgradeGuest(): Promise<void>;
  signOutUser(): Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const services = getServices();
  const [user, setUser] = useState<User | null>(null);
  const [status, setStatus] = useState<AuthState["status"]>("loading");
  const [workspace, setWorkspace] = useState<WorkspaceSummary | null>(null);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);

  useEffect(() => {
    if (!services) return;
    return onAuthStateChanged(services.auth, async (next) => {
      setUser(next);
      setStatus(next ? "signed-in" : "signed-out");
      setWorkspace(null);
      setWorkspaceError(null);
      if (!next) return;
      try {
        setWorkspace(await ensurePersonalWorkspace(services.db, next));
      } catch (error) {
        setWorkspaceError(error instanceof Error ? error.message : "Could not open your workspace.");
      }
    });
  }, [services]);

  const value = useMemo<AuthState>(() => {
    const auth = services?.auth;
    const google = new GoogleAuthProvider();
    return {
      status,
      user,
      workspace,
      workspaceError,
      signInWithGoogle: async () => void (auth && (await signInWithPopup(auth, google))),
      continueAsGuest: async () => void (auth && (await signInAnonymously(auth))),
      upgradeGuest: async () => void (auth?.currentUser && (await linkWithPopup(auth.currentUser, google))),
      signOutUser: async () => void (auth && (await signOut(auth))),
    };
  }, [services, status, user, workspace, workspaceError]);

  return <AuthContext value={value}>{children}</AuthContext>;
}

export function useAuth(): AuthState {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider");
  return value;
}
