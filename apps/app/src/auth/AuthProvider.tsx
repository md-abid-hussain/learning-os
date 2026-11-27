import {
  GoogleAuthProvider,
  isSignInWithEmailLink,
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
import { deviceOwner } from "@/data/device";
import { clearSessionState, onlyThisTab, refreshDeviceStatus, setSessionOwner } from "@/kernel/runtime";
import { storage } from "@/kernel/storage";
import { forgetJoin } from "./pendingJoin";
import { agreeToMoveGuestWork, ensureAccountToken, guestHasWork, purgeLegacyPersonalKeys, reconcileDevice, takeJustCopied, removeDeviceData, takeGuestMoveConsent, whatWouldBeLost, willMoveGuestWork } from "./accounts";
import { AuthError, classify } from "./errors";
import { clearIndexedDbPersistence, terminate } from "firebase/firestore";
import { flushLearnerSync, startLearnerSync, stopLearnerSync, uploadEverythingNow } from "@/sync/learnerSync";
import { getServices, isConfigured } from "./firebase";
import { GuestMoveDialog } from "./GuestMoveDialog";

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
  /** Whether the link being opened was asked for from a guest who wants to keep their work. Remembered on this device when the link was sent: the link itself is never trusted for it. */
  storedKeepGuestWork(): boolean;
  /** Forget the address (and the keep-my-work choice) remembered for a link that cannot be finished. */
  forgetEmailLink(): void;
  completeEmailLink(href: string, email: string, options?: { linkGuest?: boolean }): Promise<void>;
  /** With `removeData`, everything this person has on this device is removed after the last upload (it stays in their account). */
  signOutUser(options?: { removeData?: boolean }): Promise<void>;
}

const EMAIL_KEY = "los.emailForSignIn";
const EMAIL_KEEP_KEY = "los.emailKeepWork";
const AuthContext = createContext<AuthApi | null>(null);

/**
 * Sign-in for the whole app. A first visit signs in as a guest, so the first screen is never a sign-in wall. A guest can
 * become an account with Google or an email link and keep their work (linking keeps the uid). Signing in to an account that
 * already exists brings the guest's work across (see `reconcileDevice`). Without Firebase configuration the app still runs
 * locally and `status` is "unconfigured".
 */
/** Whether the signed-in person's token is fit for writes (see `ensureAccountToken`); false when they are no longer signed in. */
function tokenReadyFor(uid: string): Promise<boolean> {
  const current = getServices()?.auth.currentUser;
  return current && current.uid === uid ? ensureAccountToken(current) : Promise.resolve(false);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>(isConfigured ? "loading" : "unconfigured");
  const [user, setUser] = useState<User | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Linking keeps the same user object, so a counter tells React that it changed.
  const [version, setVersion] = useState(0);
  // A guest's work being brought into the account they signed in to: the screens wait for it (so none of them writes to the
  // guest's database while it is copied), and a failure keeps the guest's work where it is and offers to try again.
  // "asking": a guest's work is on this device and the person did not say "keep my work" when signing in, so nothing moves
  // until they answer. "checking": a guest is signing in to an account and whether they have anything to move is being read
  // (nothing is shown; a guest with nothing is not asked).
  const [move, setMove] = useState<"idle" | "checking" | "asking" | "moving" | "failed">("idle");
  const reconcile = useCallback((next: User, retrying = false, moveGuestWork = true, quiet = false) => {
    const moving = willMoveGuestWork(next) && moveGuestWork && !quiet;
    // Another tab finished the move meanwhile: this page still has the guest's database open, so it starts again.
    if (retrying && !willMoveGuestWork(next)) return location.reload();
    if (moving) setMove("moving");
    void reconcileDevice(next, db, { moveGuestWork }).then(
      (r) => {
        // Nothing was brought across, so there is nothing to announce ("your work is now in your account").
        if (quiet) takeJustCopied();
        // A different person's database is opened by reloading, so every screen reads the right one. Quietly, "none" means
        // another tab already switched: this page still has the guest's database open, so it starts again too.
        if (r.change === "switched" || quiet) location.reload();
        else setMove("idle");
      },
      (e: unknown) => {
        console.warn("Bringing the guest's work into the account did not finish", e);
        setMove(moving ? "failed" : "idle");
      },
    );
  }, []);

  useEffect(() => {
    const services = getServices();
    if (!services) return;
    const { auth } = services;
    let signingIn = false;
    return onAuthStateChanged(auth, (next) => {
      if (next) {
        signingIn = false;
        // Ask first, unless they chose "keep my work" for this sign-in. The choice is used up by this event either way, so it
        // never carries over to a later sign-in.
        const consent = takeGuestMoveConsent();
        if (willMoveGuestWork(next) && !consent) {
          setMove("checking");
          void guestHasWork(db, deviceOwner()?.uid ?? "").then((has) => {
            // They may have signed out or switched while it was read: do nothing for someone who is no longer signed in.
            if (getServices()?.auth.currentUser?.uid !== next.uid) return;
            if (has) setMove("asking");
            else reconcile(next, false, true, true); // nothing to bring: no question and no "bringing your work" screen
          });
        } else reconcile(next);
        setSessionOwner(next.uid);
        purgeLegacyPersonalKeys();
        // Progress uploads for an account only. A guest stays on this device (it is copied across if they sign in).
        if (next.isAnonymous) stopLearnerSync();
        else startLearnerSync(services.db, next.uid, () => tokenReadyFor(next.uid));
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
  }, [reconcile]);

  const refresh = useCallback(async () => {
    await getServices()?.auth.currentUser?.reload().catch(() => undefined);
    const current = getServices()?.auth.currentUser ?? user;
    // Linking keeps the uid, so this never moves anyone's work; if it ever met a different person, it must not move guest work unasked.
    if (current) await reconcileDevice(current, db, { moveGuestWork: false });
    // Linking keeps the uid and fires no auth event: start uploading progress now that this is an account.
    if (current && !current.isAnonymous) startLearnerSync(getServices()!.db, current.uid, () => tokenReadyFor(current.uid));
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
            // This Google account already has an account: sign in to it; the guest's work is copied across (they asked to keep it).
            const credential = classify(e).detail?.credential;
            if (!credential) throw e;
            agreeToMoveGuestWork();
            try {
              await signInWithCredential(auth, credential);
            } catch (failed) {
              takeGuestMoveConsent(); // the sign-in did not happen: the choice must not apply to a later one
              throw failed;
            }
            return;
          }
          await refresh();
        }),
      sendEmailLink: (email, options) =>
        run(async () => {
          if (!auth) return;
          const url = new URL("/sign-in/finish", location.origin);
          await sendSignInLinkToEmail(auth, email, { url: url.toString(), handleCodeInApp: true });
          storage.set(EMAIL_KEY, email);
          // Kept here, not in the link: whoever opens a link cannot decide that a guest's work is merged into an account.
          if (options?.keepGuestWork) storage.set(EMAIL_KEEP_KEY, "1");
          else storage.remove(EMAIL_KEEP_KEY);
        }),
      isEmailLink: (href) => (auth ? isSignInWithEmailLink(auth, href) : false),
      storedEmail: () => storage.get(EMAIL_KEY),
      storedKeepGuestWork: () => storage.get(EMAIL_KEEP_KEY) === "1",
      forgetEmailLink: () => {
        storage.remove(EMAIL_KEY);
        storage.remove(EMAIL_KEEP_KEY);
      },
      completeEmailLink: (href, email, options) =>
        run(async () => {
          if (!auth) return;
          // A sign-in link works once. Linking the guest first and signing in with the same link when the address already has an
          // account used it twice (the second try failed as "expired or already used"). So the link signs in, once: a new address
          // becomes a new account, an existing one is signed in to, and in both cases the guest's work on this device is brought
          // across by the move that follows the sign-in (they said "keep my work", so it is not asked about again).
          const keep = Boolean(options?.linkGuest && auth.currentUser?.isAnonymous);
          if (keep) agreeToMoveGuestWork();
          try {
            await signInWithEmailLink(auth, email, href);
          } catch (failed) {
            if (keep) takeGuestMoveConsent(); // the sign-in did not happen: the choice must not apply to a later one
            throw failed;
          }
          storage.remove(EMAIL_KEY);
          storage.remove(EMAIL_KEEP_KEY);
        }),
      signOutUser: (options) =>
        run(async () => {
          if (!auth) return;
          // The next person on this device gets their own database; a guest's is deleted when they are replaced.
          storage.remove(EMAIL_KEY);
          storage.remove(EMAIL_KEEP_KEY);
          forgetJoin();
          const leaving = auth.currentUser;
          // Upload the last of this person's progress first; a slow or failed upload stays on the device for the next sign-in.
          if (!options?.removeData) await flushLearnerSync();
          if (options?.removeData && leaving && !leaving.isAnonymous) {
            // One tab only: another could reopen what is being deleted, and Firestore's own cache can only be cleared from the last tab.
            if ((await onlyThisTab()) !== true) throw new AuthError("other-tabs");
            // Removing is only safe once everything is in their account, checked now by a fresh upload in this tab, not by the chip.
            const uploaded = await uploadEverythingNow(leaving.uid);
            if (uploaded !== "ok") throw new AuthError(uploaded === "offline" ? "offline" : uploaded === "not-leader" ? "other-tabs" : "unsynced");
            // Group-workspace work and unsent test answers exist only here: removing them would lose them for good.
            const lost = await whatWouldBeLost(leaving.uid);
            if (lost) throw new AuthError(lost);
            // Nothing may reopen their databases while they are deleted: sync stops, the Kernel lets go of its store (and deletes it).
            stopLearnerSync();
            clearSessionState(leaving.uid);
            try {
              const firestore = getServices()?.db;
              if (firestore) {
                // Firestore keeps its own copy of their records in this browser: shut it and clear it (the page reloads after).
                await terminate(firestore);
                await clearIndexedDbPersistence(firestore).catch(() => undefined);
              }
              await removeDeviceData(leaving.uid, db);
              await signOut(auth);
            } finally {
              // Sync is stopped and Firestore shut by now, whatever happened: the page starts again from what is left.
              location.reload();
            }
            return;
          }
          await signOut(auth);
        }),
    };
    // `version` is a dependency on purpose: linking keeps the same user object.
  }, [status, user, error, refresh, version]);

  if (move === "checking") return <div className="min-h-dvh bg-paper" aria-hidden />;

  if (move === "asking") {
    const current = getServices()?.auth.currentUser ?? user;
    // Another tab may have answered already: then this page has the wrong database open, and starts again.
    const answer = (yes: boolean) => current && (willMoveGuestWork(current) ? reconcile(current, false, yes) : location.reload());
    return <GuestMoveDialog onAnswer={answer} />;
  }

  if (move !== "idle") {
    const current = getServices()?.auth.currentUser ?? user;
    return (
      <div role={move === "failed" ? "alert" : "status"} className="grid min-h-dvh place-items-center bg-paper p-6 text-ink">
        <div className="flex max-w-[440px] flex-col gap-3">
          <h1 className="font-serif text-h3">{move === "moving" ? "Bringing your work into your account…" : "Your work could not be brought across"}</h1>
          <p className="text-body text-ink-2">
            {move === "moving" ? "Your courses, sources and progress from this device are being added to your account. This takes a moment." : "Nothing was lost: your work is still on this device. Try again. If it keeps failing, this device may be short of storage space: free some up, then reload."}
          </p>
          {move === "failed" && current && (
            <div>
              <button type="button" autoFocus onClick={() => reconcile(current, true)} className="h-10 rounded-full bg-ink px-5 text-small font-medium text-paper">
                Try again
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthApi {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
