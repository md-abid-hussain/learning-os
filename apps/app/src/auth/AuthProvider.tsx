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
  type User,
} from "firebase/auth";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { db } from "@/data/db";
import { clearSessionState, refreshDeviceStatus, setSessionOwner } from "@/kernel/runtime";
import { storage } from "@/kernel/storage";
import { forgetJoin } from "./pendingJoin";
import { reconcileDevice } from "./accounts";
import { classify } from "./errors";
import { flushLearnerSync, startLearnerSync, stopLearnerSync } from "@/sync/learnerSync";
import { getServices, isConfigured } from "./firebase";

export { AuthError, type AuthFailure } from "./errors";

export type AuthStatus = "unconfigured" | "loading" | "ready" | "error";

export interface AuthApi {
  status: AuthStatus;
  user: User | null;
  /** True for an anonymous (guest) user. */
  isGuest: boolean;
  error: string | null;
  signInWithGoogle(): Promise<void>;
  /** Turn the guest into a full account with Google and keep everything they did (the same uid, so nothing moves). */
  upgradeWithGoogle(): Promise<void>;
  /** Email a sign-in link. With `keepGuestWork` the link upgrades the guest instead of replacing them. */
  sendEmailLink(email: string, options?: { keepGuestWork?: boolean }): Promise<void>;
  isEmailLink(href: string): boolean;
  storedEmail(): string | null;
  completeEmailLink(href: string, email: string, options?: { linkGuest?: boolean }): Promise<void>;
  signOutUser(): Promise<void>;
}

const EMAIL_KEY = "los.emailForSignIn";
const AuthContext = createContext<AuthApi | null>(null);

/**
 * Sign-in for the whole app. A first visit signs in as a guest, so the first screen is never a sign-in wall. A guest can
 * become an account with Google or an email link and keep their work (linking keeps the uid). Signing in to an account that
 * already exists brings the guest's work across (see `reconcileDevice`). Without Firebase configuration the app still runs
 * locally and `status` is "unconfigured".
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>(isConfigured ? "loading" : "unconfigured");
  const [user, setUser] = useState<User | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Linking keeps the same user object, so a counter tells React that it changed.
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const services = getServices();
    if (!services) return;
    const { auth } = services;
    let signingIn = false;
    return onAuthStateChanged(auth, (next) => {
      if (next) {
        signingIn = false;
        void reconcileDevice(next, db).then((r) => {
          // A different person's database is opened by reloading, so every screen reads the right one.
          if (r.change === "switched") location.reload();
        });
        setSessionOwner(next.uid);
        // Progress uploads for an account only. A guest stays on this device (it is copied across if they sign in).
        if (next.isAnonymous) stopLearnerSync();
        else startLearnerSync(services.db, next.uid);
        void refreshDeviceStatus();
        setUser(next);
        setStatus("ready");
        return;
      }
      stopLearnerSync();
      clearSessionState();
      setUser(null);
      setStatus("loading");
      if (signingIn) return;
      signingIn = true;
      signInAnonymously(auth).catch((e: unknown) => {
        signingIn = false;
        setError(e instanceof Error ? e.message : "Could not start a guest session.");
        setStatus("error");
      });
    });
  }, []);

  const refresh = useCallback(async () => {
    await getServices()?.auth.currentUser?.reload().catch(() => undefined);
    const current = getServices()?.auth.currentUser;
    if (current) await reconcileDevice(current, db);
    // Linking keeps the uid and fires no auth event: start uploading progress now that this is an account.
    if (current && !current.isAnonymous) startLearnerSync(getServices()!.db, current.uid);
    setVersion((v) => v + 1);
  }, []);

  const value = useMemo<AuthApi>(() => {
    const auth = getServices()?.auth;
    const run = async <T,>(action: () => Promise<T>): Promise<T> => {
      try {
        return await action();
      } catch (e) {
        throw classify(e);
      }
    };
    return {
      status,
      user: auth?.currentUser ?? user,
      isGuest: Boolean((auth?.currentUser ?? user)?.isAnonymous),
      error,
      signInWithGoogle: () => run(async () => void (auth && (await signInWithPopup(auth, new GoogleAuthProvider())))),
      upgradeWithGoogle: () =>
        run(async () => {
          if (!auth?.currentUser) return;
          try {
            await linkWithPopup(auth.currentUser, new GoogleAuthProvider());
          } catch (e) {
            // This Google account already has an account: sign in to it; the guest's work is copied across.
            const credential = classify(e).detail?.credential;
            if (!credential) throw e;
            await signInWithCredential(auth, credential);
            return;
          }
          await refresh();
        }),
      sendEmailLink: (email, options) =>
        run(async () => {
          if (!auth) return;
          const url = new URL("/sign-in/finish", location.origin);
          if (options?.keepGuestWork) url.searchParams.set("keep", "1");
          await sendSignInLinkToEmail(auth, email, { url: url.toString(), handleCodeInApp: true });
          storage.set(EMAIL_KEY, email);
        }),
      isEmailLink: (href) => (auth ? isSignInWithEmailLink(auth, href) : false),
      storedEmail: () => storage.get(EMAIL_KEY),
      completeEmailLink: (href, email, options) =>
        run(async () => {
          if (!auth) return;
          if (options?.linkGuest && auth.currentUser?.isAnonymous) {
            const credential = EmailAuthProvider.credentialWithLink(email, href);
            try {
              await linkWithCredential(auth.currentUser, credential);
            } catch (e) {
              // This address already has an account: sign in to it; the guest's work is copied across.
              if (classify(e).failure !== "exists") throw e;
              await signInWithCredential(auth, credential);
              storage.remove(EMAIL_KEY);
              return;
            }
            await refresh();
          } else {
            await signInWithEmailLink(auth, email, href);
          }
          storage.remove(EMAIL_KEY);
        }),
      signOutUser: () =>
        run(async () => {
          if (!auth) return;
          // The next person on this device gets their own database; a guest's is deleted when they are replaced.
          storage.remove(EMAIL_KEY);
          forgetJoin();
          // Upload the last of this person's progress first; a slow or failed upload stays on the device for the next sign-in.
          await flushLearnerSync();
          await signOut(auth);
        }),
    };
    // `version` is a dependency on purpose: linking keeps the same user object.
  }, [status, user, error, refresh, version]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthApi {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
