import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  isSignInWithEmailLink,
  linkWithCredential,
  linkWithPopup,
  onAuthStateChanged,
  sendSignInLinkToEmail,
  signInAnonymously,
  signInWithCredential,
  signInWithEmailLink,
  signInWithPopup,
  signOut,
  type AuthCredential,
  type User,
} from "firebase/auth";
import { getServices } from "../firebase";
import { storage } from "../lib/storage";
import { ensurePersonalWorkspace, type WorkspaceSummary } from "../workspace/bootstrap";

/** What the sign-in screens can tell a person. Raw Firebase error codes never reach the screen. */
export type AuthFailure = "cancelled" | "expired" | "exists" | "offline" | "other";

export class AuthError extends Error {
  constructor(
    public failure: AuthFailure,
    /** Set with `exists`: the address that already has an account, and the credential to sign in with. */
    public detail?: { email?: string; credential?: AuthCredential },
  ) {
    super(failure);
    this.name = "AuthError";
  }
}

const POPUP_CANCELLED = ["auth/popup-closed-by-user", "auth/popup-blocked", "auth/cancelled-popup-request", "auth/user-cancelled"];
const LINK_EXPIRED = ["auth/invalid-action-code", "auth/expired-action-code", "auth/invalid-email"];

function classify(error: unknown): AuthError {
  if (error instanceof AuthError) return error;
  const code = (error as { code?: string } | null)?.code ?? "";
  if (POPUP_CANCELLED.includes(code)) return new AuthError("cancelled");
  if (LINK_EXPIRED.includes(code)) return new AuthError("expired");
  if (code === "auth/network-request-failed") return new AuthError("offline");
  if (code === "auth/credential-already-in-use" || code === "auth/email-already-in-use") {
    const data = (error as { customData?: { email?: string } }).customData;
    return new AuthError("exists", { email: data?.email, credential: GoogleAuthProvider.credentialFromError(error as never) ?? undefined });
  }
  return new AuthError("other");
}

const EMAIL_KEY = "learning-os:email-for-sign-in";

interface AuthState {
  status: "loading" | "signed-out" | "signed-in";
  user: User | null;
  workspace: WorkspaceSummary | null;
  /** Set when the personal workspace could not be created or read (for example rules not deployed yet). */
  workspaceError: string | null;
  signInWithGoogle(): Promise<void>;
  continueAsGuest(): Promise<void>;
  /** Email the person a sign-in link. With `keepGuestWork`, opening the link links the guest account. */
  sendEmailLink(email: string, options?: { keepGuestWork?: boolean }): Promise<void>;
  /** The address the link was sent to from this device, if it was. */
  storedEmail(): string | null;
  isEmailLink(href: string): boolean;
  /** Finish an email-link sign-in. Asks for the address when it was not stored on this device. */
  completeEmailLink(href: string, email: string, options?: { linkGuest?: boolean }): Promise<void>;
  /** Turn a guest into a full account and keep everything they did (Firebase account linking). */
  upgradeWithGoogle(): Promise<void>;
  /** Sign in to the account a guest tried to link, then bring the guest's work across. */
  signInAndCopyGuestWork(credential: AuthCredential): Promise<void>;
  signOutUser(): Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const services = getServices();
  const [user, setUser] = useState<User | null>(null);
  const [status, setStatus] = useState<AuthState["status"]>(services ? "loading" : "signed-out");
  const [workspace, setWorkspace] = useState<WorkspaceSummary | null>(null);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  // Linking a guest keeps the same user object, so a counter tells React that it changed.
  const [, setVersion] = useState(0);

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

  const refresh = useCallback(async () => {
    await services?.auth.currentUser?.reload();
    setVersion((value) => value + 1);
  }, [services]);

  const value = useMemo<AuthState>(() => {
    const auth = services?.auth;
    const run = async <T,>(action: () => Promise<T>): Promise<T> => {
      try {
        return await action();
      } catch (error) {
        throw classify(error);
      }
    };
    return {
      status,
      user,
      workspace,
      workspaceError,
      signInWithGoogle: () => run(async () => void (auth && (await signInWithPopup(auth, new GoogleAuthProvider())))),
      continueAsGuest: () => run(async () => void (auth && (await signInAnonymously(auth)))),
      sendEmailLink: (email, options) =>
        run(async () => {
          if (!auth) return;
          const url = new URL("/sign-in/finish", location.origin);
          if (options?.keepGuestWork) url.searchParams.set("keep", "1");
          await sendSignInLinkToEmail(auth, email, { url: url.toString(), handleCodeInApp: true });
          storage.set(EMAIL_KEY, email);
        }),
      storedEmail: () => storage.get(EMAIL_KEY),
      isEmailLink: (href) => (auth ? isSignInWithEmailLink(auth, href) : false),
      completeEmailLink: (href, email, options) =>
        run(async () => {
          if (!auth) return;
          if (options?.linkGuest && auth.currentUser?.isAnonymous) {
            await linkWithCredential(auth.currentUser, EmailAuthProvider.credentialWithLink(email, href));
            await refresh();
          } else {
            await signInWithEmailLink(auth, email, href);
          }
          storage.remove(EMAIL_KEY);
        }),
      upgradeWithGoogle: () =>
        run(async () => {
          if (!auth?.currentUser) return;
          await linkWithPopup(auth.currentUser, new GoogleAuthProvider());
          await refresh();
        }),
      signInAndCopyGuestWork: (credential) =>
        run(async () => {
          if (!auth) return;
          // Nothing a guest can make is stored yet (packs, progress and notes arrive in later waves), so
          // there is nothing to copy. The copy step belongs here, between reading the guest's data and
          // signing in, and it must only ever write into the existing account's Personal workspace.
          await signInWithCredential(auth, credential);
        }),
      signOutUser: () => run(async () => void (auth && (await signOut(auth)))),
    };
  }, [services, status, user, workspace, workspaceError, refresh]);

  return <AuthContext value={value}>{children}</AuthContext>;
}

export function useAuth(): AuthState {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider");
  return value;
}
