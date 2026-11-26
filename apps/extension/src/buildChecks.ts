/** The build-time settings a production build cannot work without. */
export const REQUIRED_PRODUCTION_ENV = ["VITE_WEB_APP_URL", "VITE_FIREBASE_API_KEY", "VITE_FIREBASE_AUTH_DOMAIN", "VITE_FIREBASE_PROJECT_ID", "VITE_FIREBASE_APP_ID", "VITE_FIREBASE_MESSAGING_SENDER_ID"] as const;

/**
 * What is wrong with the environment of a production build, as sentences for the person running it. A missing
 * `VITE_WEB_APP_URL` used to fall back silently to the hosted address, which hides a build pointed at the wrong app;
 * a local or non-https address would ship an extension whose hand-off only works on one machine.
 */
export function productionEnvProblems(env: Record<string, string | undefined>): string[] {
  const problems: string[] = [];
  for (const name of REQUIRED_PRODUCTION_ENV) if (!env[name]?.trim()) problems.push(`${name} is not set`);
  const url = env.VITE_WEB_APP_URL?.trim();
  if (url) {
    try {
      const u = new URL(url);
      if (u.protocol !== "https:") problems.push("VITE_WEB_APP_URL must be an https address in a production build");
    } catch {
      problems.push("VITE_WEB_APP_URL is not an address");
    }
  }
  if (env.VITE_APPCHECK_DEBUG_TOKEN?.trim()) problems.push("VITE_APPCHECK_DEBUG_TOKEN is set; a production build must not carry a debug token");
  return problems;
}
