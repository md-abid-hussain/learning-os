/** The addresses the hosted app lives at, and the local one for development. */
export const DEFAULT_WEB_APP = "https://learning-os-ai.web.app";
const BASE_MATCHES = ["http://localhost/*", "https://learning-os-ai.web.app/*", "https://learning-os-ai.firebaseapp.com/*"];

/**
 * The manifest's `externally_connectable.matches`: the defaults, plus the origin of `VITE_WEB_APP_URL` when a build points
 * "Continue in the app" somewhere else, so the app it opens is also allowed to pull the inbox. Anything that is not a plain
 * http(s) address is ignored, and only the origin is kept (no path, no wildcard host).
 */
export function connectableMatches(webAppUrl?: string, opts: { production?: boolean } = {}): string[] {
  // A production build does not let a page on any local port read the inbox; only a localhost app address (VITE_WEB_APP_URL) re-adds it.
  const out = opts.production ? BASE_MATCHES.filter((m) => !m.startsWith("http://localhost")) : [...BASE_MATCHES];
  if (webAppUrl) {
    try {
      const u = new URL(webAppUrl);
      if ((u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password && u.hostname) {
        const match = u.hostname === "localhost" ? "http://localhost/*" : `${u.origin}/*`;
        if (!out.includes(match)) out.push(match);
      }
    } catch {
      /* not an address: the defaults stand */
    }
  }
  return out;
}

/**
 * Defence in depth behind `externally_connectable`: the sender of an external message must come from the web page of an
 * origin on the list (not another extension, not a missing origin). Chrome ignores the port in a localhost pattern, so this does too.
 */
export function isAllowedSender(sender: { id?: string; origin?: string; url?: string; tab?: unknown } | undefined, matches: readonly string[]): boolean {
  if (!sender) return false;
  const raw = sender.origin ?? sender.url;
  if (!raw) return false;
  let from: URL;
  try {
    from = new URL(raw);
  } catch {
    return false;
  }
  if (from.protocol !== "https:" && from.protocol !== "http:") return false;
  return matches.some((m) => {
    try {
      const allowed = new URL(m.replace(/\/\*$/, "/"));
      if (allowed.hostname === "localhost") return from.protocol === "http:" && from.hostname === "localhost";
      return from.origin === allowed.origin;
    } catch {
      return false;
    }
  });
}
