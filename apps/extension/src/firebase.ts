import { initializeApp, type FirebaseApp } from "firebase/app";
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from "firebase/app-check";
import { getAI, GoogleAIBackend, type AI } from "firebase/ai";

/*
 * Build-time values are read as `import.meta.env.NAME` directly (never through an alias) so Vite replaces them and removes the
 * dead branches: a production build contains no debug token.
 */
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
};

export const isConfigured = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId);

/**
 * `debug`: development build (`pnpm build:dev`, mode "development"), a registered debug token stands in for attestation.
 * `missing`: a production build. reCAPTCHA Enterprise cannot run in an extension page (it loads a script from the network,
 * which Manifest V3 forbids), so there is no App Check token and cloud calls are rejected where App Check is enforced.
 */
export type AppCheckState = "debug" | "missing";

export interface Services {
  app: FirebaseApp;
  ai: AI;
  appCheck: AppCheckState;
}

let services: Services | null = null;

export function getServices(): Services | null {
  if (!isConfigured) return null;
  if (services) return services;
  const app = initializeApp(firebaseConfig);
  let appCheck: AppCheckState = "missing";
  if (import.meta.env.MODE === "development") {
    (self as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN?: string | boolean }).FIREBASE_APPCHECK_DEBUG_TOKEN = import.meta.env.VITE_APPCHECK_DEBUG_TOKEN || true;
    initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider("local-development-only"), isTokenAutoRefreshEnabled: true });
    appCheck = "debug";
  }
  const ai = getAI(app, { backend: new GoogleAIBackend(), useLimitedUseAppCheckTokens: true });
  services = { app, ai, appCheck };
  return services;
}
