/** The hosted app's test site: the same app, built for the judges' trial, so captures and saved passages reach its Library and Notes too. */
export const TEST_SITE_MATCHES = ["https://fb-ailogic26vrt-3333.web.app/*", "https://fb-ailogic26vrt-3333.firebaseapp.com/*"];

/** The addresses the hosted app lives at (the live project and its test site), and the local one for development. */
const BASE_MATCHES = ["http://localhost/*", "https://learning-os-ai.web.app/*", "https://learning-os-ai.firebaseapp.com/*", ...TEST_SITE_MATCHES];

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

/** True for a match that lets a page on a local port reach the extension. */
export const isLocalMatch = (match: string): boolean => /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?:[:/]|$)/i.test(match);

/**
 * What is wrong with the manifest a production build is about to ship: a local match when the app address is not local, or
 * a match that is not a plain https origin pattern. An empty list means it is fine.
 */
export function productionManifestProblems(matches: readonly string[], webAppUrl?: string): string[] {
  const problems: string[] = [];
  const appIsLocal = !!webAppUrl && isLocalMatch(webAppUrl);
  for (const m of matches) {
    if (isLocalMatch(m)) {
      if (!appIsLocal) problems.push(`externally_connectable lists a local address (${m}) in a production build`);
    } else if (!/^https:\/\/[a-z0-9.-]+\/\*$/i.test(m)) problems.push(`externally_connectable lists "${m}", which is not an https origin pattern`);
  }
  return problems;
}
