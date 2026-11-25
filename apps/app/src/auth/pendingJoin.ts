import { storage } from "@/kernel/storage";

/**
 * A class invite followed while signed out (as a guest): kept across sign-in so the person comes back to it instead of
 * landing on Home with a link to open again. Only the invite's own shape is accepted, it expires after an hour, and it is
 * read once, so nothing else can be put here to steer where sign-in ends.
 */
export const PENDING_JOIN_KEY = "los.pendingJoin";
export const PENDING_JOIN_TTL_MS = 60 * 60 * 1000;
const TOKEN = /^[A-Za-z0-9_-]{16,64}\.[A-Za-z0-9_-]{22,64}$/;

export function rememberJoin(token: string, now = Date.now()): void {
  if (TOKEN.test(token)) storage.set(PENDING_JOIN_KEY, JSON.stringify({ token, at: now }));
}

export function forgetJoin(): void {
  storage.remove(PENDING_JOIN_KEY);
}

/** Where to go after sign-in: the remembered invite's page, once, or Home. */
export function takeAfterSignIn(now = Date.now()): string {
  const raw = storage.get(PENDING_JOIN_KEY);
  forgetJoin();
  if (!raw) return "/";
  try {
    const v = JSON.parse(raw) as { token?: unknown; at?: unknown };
    if (typeof v.token === "string" && typeof v.at === "number" && now - v.at <= PENDING_JOIN_TTL_MS && TOKEN.test(v.token)) return `/join/${v.token}`;
  } catch {
    /* unreadable: Home */
  }
  return "/";
}
