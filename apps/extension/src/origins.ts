/** The addresses the hosted app lives at, and the local one for development. */
export const DEFAULT_WEB_APP = "https://learning-os-ai.web.app";
const BASE_MATCHES = ["http://localhost/*", "https://learning-os-ai.web.app/*", "https://learning-os-ai.firebaseapp.com/*"];

/**
 * The manifest's `externally_connectable.matches`: the defaults, plus the origin of `VITE_WEB_APP_URL` when a build points
 * "Continue in the app" somewhere else, so the app it opens is also allowed to pull the inbox. Anything that is not a plain
 * http(s) address is ignored, and only the origin is kept (no path, no wildcard host).
 */
export function connectableMatches(webAppUrl?: string): string[] {
  const out = [...BASE_MATCHES];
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
