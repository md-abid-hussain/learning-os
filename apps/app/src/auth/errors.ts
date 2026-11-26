import { GoogleAuthProvider, type AuthCredential } from "firebase/auth";

/** What the sign-in screens can tell a person. Raw Firebase error codes never reach the screen. */
export type AuthFailure = "cancelled" | "expired" | "wrong-address" | "exists" | "offline" | "unsynced" | "other";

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

/** What the sign-in screens say for each failure, in one place so the sign-in page and the email-link page never differ. */
export const AUTH_WORDS: Record<AuthFailure, string> = {
  cancelled: "Sign-in was closed before it finished.",
  expired: "That link has expired or was already used. Ask for a new one.",
  "wrong-address": "That is not the address the link was sent to. Check it and try again.",
  exists: "That account already exists. Sign in with it instead.",
  offline: "You are offline. Signing in needs the internet.",
  unsynced: "Some of your work has not reached your account yet, so nothing was removed. Try again when you are online, or sign out and keep it here.",
  other: "That did not work. Try again.",
};

const POPUP_CANCELLED = ["auth/popup-closed-by-user", "auth/popup-blocked", "auth/cancelled-popup-request", "auth/user-cancelled"];
const LINK_EXPIRED = ["auth/invalid-action-code", "auth/expired-action-code"];

export function classify(error: unknown): AuthError {
  if (error instanceof AuthError) return error;
  const code = (error as { code?: string } | null)?.code ?? "";
  if (POPUP_CANCELLED.includes(code)) return new AuthError("cancelled");
  if (LINK_EXPIRED.includes(code)) return new AuthError("expired");
  // The link itself is still good; the address typed with it was not the one it was sent to.
  if (code === "auth/invalid-email") return new AuthError("wrong-address");
  if (code === "auth/network-request-failed") return new AuthError("offline");
  if (code === "auth/credential-already-in-use" || code === "auth/email-already-in-use") {
    const data = (error as { customData?: { email?: string } }).customData;
    return new AuthError("exists", { email: data?.email, credential: GoogleAuthProvider.credentialFromError(error as never) ?? undefined });
  }
  return new AuthError("other");
}
