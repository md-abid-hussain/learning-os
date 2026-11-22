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
  type Auth,
  type AuthCredential,
  type User,
  type UserCredential,
} from "firebase/auth";
import { clearSessionState, setSessionOwner } from "../ai/runtime";
import { getServices } from "../firebase";
import { AuthError, classify } from "./errors";

export { AuthError, type AuthFailure } from "./errors";
import { clearJoinLink } from "@/shell/nav";
import { storage } from "../lib/storage";
import { deleteLearnerStorage, flushLearnerSync, learnerStorage, requestSync, startLearnerSync, stopLearnerSync } from "../sync/learnerSync";
import { getPackRepository, notifyPacksChanged } from "../packs/store";
import { discardGuestWork, readGuestWork, writeGuestWork } from "./guestWork";
import { openPersonalWorkspace, WorkspaceOpenError, type WorkspaceSummary } from "../workspace/bootstrap";
import { forgetPersonal, readRememberedPersonal, rememberPersonal } from "../workspace/remember";

const WORKSPACE_RETRY_MS = 30_000;
const EMAIL_KEY = "learning-os:email-for-sign-in";
/** Who was signed in last on this device, so a change of account is noticed even across a reload or an expired session. */
const LAST_ACCOUNT_KEY = "learning-os:last-account";

interface LastAccount {
  uid: string;
  guest: boolean;
}

function readLastAccount(): LastAccount | null {
  try {
    const parsed = JSON.parse(storage.get(LAST_ACCOUNT_KEY) ?? "null") as Partial<LastAccount> | null;
    return parsed && typeof parsed.uid === "string" ? { uid: parsed.uid, guest: parsed.guest === true } : null;
  } catch {
    return null;
  }
}

function rememberAccount(user: User | null): void {
  if (user) storage.set(LAST_ACCOUNT_KEY, JSON.stringify({ uid: user.uid, guest: user.isAnonymous }));
  else storage.remove(LAST_ACCOUNT_KEY);
}

/** The guest whose work is being copied into an account right now: its leftovers are deleted only after the copy. */
let copyingFrom: string | null = null;

/**
 * Whatever the account that just left kept for itself on this device: the address a sign-in link went to, a pending
 * invite, queued AI jobs, traces and usage. Runs on every change of account, not only on the Sign out button. A guest
 * can never sign back in, so their packs and study history are deleted too (the person was warned before signing out).
 */
function clearLeavingAccount(leaving: LastAccount, nextUid: string | null): void {
  storage.remove(EMAIL_KEY);
  // A guest who opened an invite and then signs in to their account still wants to join.
  if (!leaving.guest || nextUid === null) clearJoinLink();
  clearSessionState(leaving.uid);
  if (leaving.guest && copyingFrom !== leaving.uid) void discardGuestWork(leaving.uid, getPackRepository(), deleteLearnerStorage).then(notifyPacksChanged);
}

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
  signInAndCopyGuestWork(credential: AuthCredential): Promise<{ copied: boolean }>;
  signOutUser(): Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

/**
 * Sign in as another account. When a guest is signed in, their packs and study events are read first (a failure there
 * stops before anything changes), then copied into the account's Personal workspace on this device, where the next sync
 * uploads them. The guest's leftovers are deleted only after the copy. `copied` is false when the copy could not be
 * finished: the person is signed in, and the guest's work stays on the device.
 */
async function switchAccount(auth: Auth, signIn: () => Promise<UserCredential>): Promise<{ copied: boolean }> {
  const guest = auth.currentUser?.isAnonymous ? auth.currentUser.uid : null;
  if (!guest) {
    await signIn();
    return { copied: false };
  }
  const repo = getPackRepository();
  const work = await readGuestWork(guest, repo, learnerStorage(guest).events);
  copyingFrom = guest;
  try {
    const { user } = await signIn();
    try {
      await writeGuestWork(work, user.uid, repo, learnerStorage(user.uid).events);
    } catch {
      return { copied: false };
    }
    notifyPacksChanged();
    void requestSync({ force: true });
    await discardGuestWork(guest, repo, deleteLearnerStorage);
    return { copied: true };
  } finally {
    copyingFrom = null;
  }
}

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
      const leaving = readLastAccount();
      if (leaving && leaving.uid !== (next?.uid ?? null)) clearLeavingAccount(leaving, next?.uid ?? null);
      rememberAccount(next);
      setSessionOwner(next?.uid ?? null);
      setUser(next);
      setStatus(next ? "signed-in" : "signed-out");
      setWorkspaceError(null);
      if (!next) {
        setWorkspace(null);
        return;
      }
      // Show the last Personal workspace for this person immediately. The read below replaces it.
      setWorkspace(readRememberedPersonal(next.uid));
      try {
        const opened = await openPersonalWorkspace(services.db, next);
        if (mine !== latest) return;
        setWorkspace(opened);
        rememberPersonal(next.uid, opened);
      } catch (error) {
        if (mine !== latest) return;
        const reason = error instanceof WorkspaceOpenError ? error.reason : "unreachable";
        setWorkspaceError(reason);
        // A denied read is not a workspace this account can use. An unreachable one keeps the last copy so study still opens.
        if (reason === "denied") {
          setWorkspace(null);
          forgetPersonal(next.uid);
        }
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

  // The workspace could not be opened: try again when the connection comes back, and every half minute while the
  // server stays unreachable. A refusal (rules not deployed, no access) does not heal by waiting, so it is not retried.
  useEffect(() => {
    if (workspaceError === null) return;
    const retry = () => setAttempt((n) => n + 1);
    addEventListener("online", retry);
    const timer = workspaceError === "unreachable" ? setInterval(() => navigator.onLine && retry(), WORKSPACE_RETRY_MS) : undefined;
    return () => {
      removeEventListener("online", retry);
      clearInterval(timer);
    };
  }, [workspaceError]);

  const refresh = useCallback(async () => {
    try {
      await services?.auth.currentUser?.reload();
    } finally {
      // A linked guest is a full account now, even when the reload failed: a stale "guest" marker would delete their work.
      rememberAccount(services?.auth.currentUser ?? null);
    }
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
            // A guest who signs in to an account that already exists keeps their work: it is copied across.
            await switchAccount(auth, () => signInWithEmailLink(auth, email, href));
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
          if (!auth) return { copied: false };
          return switchAccount(auth, () => signInWithCredential(auth, credential));
        }),
      signOutUser: () =>
        run(async () => {
          if (!auth) return;
          // Hand the last study session to the server while the rules still know who this is. Bounded, never throws.
          await flushLearnerSync();
          // Nothing of this person's stays behind for the next one: the change of account clears it (see clearLeavingAccount).
          await signOut(auth);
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
