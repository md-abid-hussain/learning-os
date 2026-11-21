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
import { clearSessionState, setSessionOwner } from "../ai/runtime";
import { getServices } from "../firebase";
import { AuthError, classify } from "./errors";

export { AuthError, type AuthFailure } from "./errors";
import { clearJoinLink } from "@/shell/nav";
import { storage } from "../lib/storage";
import { flushLearnerSync, startLearnerSync, stopLearnerSync } from "../sync/learnerSync";
import { openPersonalWorkspace, WorkspaceOpenError, type WorkspaceSummary } from "../workspace/bootstrap";

const EMAIL_KEY = "learning-os:email-for-sign-in";

interface AuthState {
  status: "loading" | "signed-out" | "signed-in";
  user: User | null;
  workspace: WorkspaceSummary | null;
  /** Set when the personal workspace could not be created or read (for example rules not deployed yet). Never raw SDK text. */
  workspaceError: WorkspaceOpenError["reason"] | null;
  /** Try to open the workspace again (after "Try again" or when the connection returns). */
  retryWorkspace(): void;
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
  const [workspaceError, setWorkspaceError] = useState<WorkspaceOpenError["reason"] | null>(null);
  const [attempt, setAttempt] = useState(0);
  // Linking a guest keeps the same user object, so a counter tells React that it changed.
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!services) return;
    // Each auth change gets a number; a slow workspace bootstrap from an earlier change must not overwrite a later one.
    let latest = 0;
    const unsubscribe = onAuthStateChanged(services.auth, async (next) => {
      const mine = ++latest;
      setSessionOwner(next?.uid ?? null);
      setUser(next);
      setStatus(next ? "signed-in" : "signed-out");
      setWorkspace(null);
      setWorkspaceError(null);
      if (!next) return;
      try {
        const opened = await openPersonalWorkspace(services.db, next);
        if (mine === latest) setWorkspace(opened);
      } catch (error) {
        if (mine === latest) setWorkspaceError(error instanceof WorkspaceOpenError ? error.reason : "unreachable");
      }
    });
    return () => {
      latest++;
      unsubscribe();
    };
  }, [services, attempt]);

  // Learner sync runs for as long as someone is signed in, whatever screen they are on.
  const uid = user?.uid;
  useEffect(() => {
    if (!services || !uid) return;
    startLearnerSync(services.db, uid);
    return stopLearnerSync;
  }, [services, uid]);

  // The workspace could not be opened while offline: try again when the connection comes back.
  useEffect(() => {
    if (workspaceError === null) return;
    const retry = () => setAttempt((n) => n + 1);
    addEventListener("online", retry);
    return () => removeEventListener("online", retry);
  }, [workspaceError]);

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
      retryWorkspace: () => setAttempt((n) => n + 1),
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
      signOutUser: () =>
        run(async () => {
          if (!auth) return;
          // Hand the last study session to the server while the rules still know who this is. Bounded, never throws.
          await flushLearnerSync();
          await signOut(auth);
          // Nothing of this person's stays behind for the next one on this device.
          storage.remove(EMAIL_KEY);
          clearJoinLink();
          clearSessionState();
        }),
    };
    // `version` is a dependency on purpose: linking keeps the same user object, so the counter is what changes.
  }, [services, status, user, workspace, workspaceError, refresh, version]);

  return <AuthContext value={value}>{children}</AuthContext>;
}

export function useAuth(): AuthState {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider");
  return value;
}
