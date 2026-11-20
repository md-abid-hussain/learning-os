import { initializeApp, type FirebaseApp } from "firebase/app";
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from "firebase/app-check";
import { getAuth, type Auth } from "firebase/auth";
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from "firebase/firestore";
import { getAI, GoogleAIBackend, type AI } from "firebase/ai";

const env = import.meta.env;

const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  appId: env.VITE_FIREBASE_APP_ID,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
};

/** False until the developer has filled in `.env.local`. The app then shows the setup screen. */
export const isConfigured = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId);

export type AppCheckState = "enforced" | "debug" | "missing";

export interface Services {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
  ai: AI;
  appCheck: AppCheckState;
}

let services: Services | null = null;

function startAppCheck(app: FirebaseApp): AppCheckState {
  const siteKey = env.VITE_RECAPTCHA_ENTERPRISE_SITE_KEY;
  if (env.DEV) {
    // Local development only: a registered debug token stands in for attestation.
    // The token comes from a git-ignored env file, or is generated and printed in the console.
    (self as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN?: string | boolean }).FIREBASE_APPCHECK_DEBUG_TOKEN =
      env.VITE_APPCHECK_DEBUG_TOKEN || true;
  } else if (!siteKey) {
    // Firebase AI Logic enforces App Check, so AI calls will be rejected without it.
    return "missing";
  }
  initializeAppCheck(app, {
    provider: new ReCaptchaEnterpriseProvider(siteKey || "local-development-only"),
    isTokenAutoRefreshEnabled: true,
  });
  return env.DEV ? "debug" : "enforced";
}

/** Firebase services, created once. Returns null when the app has no configuration yet. */
export function getServices(): Services | null {
  if (!isConfigured) return null;
  if (services) return services;
  const app = initializeApp(firebaseConfig);
  const appCheck = startAppCheck(app); // must run before any Firebase AI Logic call
  const db = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
  });
  const ai = getAI(app, { backend: new GoogleAIBackend(), useLimitedUseAppCheckTokens: true });
  services = { app, auth: getAuth(app), db, ai, appCheck };
  return services;
}
