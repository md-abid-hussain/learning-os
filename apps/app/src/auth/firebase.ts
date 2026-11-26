import { initializeApp, type FirebaseApp } from "firebase/app";
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from "firebase/app-check";
import { connectAuthEmulator, getAuth, type Auth } from "firebase/auth";
import {
  connectFirestoreEmulator,
  initializeFirestore,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from "firebase/firestore";
import { getAI, GoogleAIBackend, type AI } from "firebase/ai";

/*
 * Same pattern and the same env vars as the previous web app (same Firebase project), without the AI Logic and
 * credits-project parts: AI calls live in the Kernel (packages/kernel), not here. Every build-time value is read as
 * `import.meta.env.NAME` directly, never through an alias, so Vite can replace it and drop dead branches.
 */

const emulatorsRequested = import.meta.env.VITE_USE_EMULATORS === "true" || import.meta.env.MODE === "emulators";

if (import.meta.env.PROD && emulatorsRequested) {
  throw new Error("Emulator mode is for development only. Unset VITE_USE_EMULATORS and rebuild.");
}

/** Development only: a build-time constant, so every emulator branch is removed from a production bundle. */
export const useEmulators = import.meta.env.DEV && emulatorsRequested;

const EMULATOR_HOST = "127.0.0.1";
const EMULATOR_PORTS = {
  auth: Number(import.meta.env.VITE_EMULATOR_AUTH_PORT) || 9099,
  firestore: Number(import.meta.env.VITE_EMULATOR_FIRESTORE_PORT) || 8080,
};
const EMULATOR_PROJECT = "demo-learning-os";

const firebaseConfig = useEmulators
  ? { apiKey: "demo-api-key", authDomain: `${EMULATOR_PROJECT}.firebaseapp.com`, projectId: EMULATOR_PROJECT, appId: "demo-app-id", messagingSenderId: undefined }
  : {
      apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
      authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
      projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
      appId: import.meta.env.VITE_FIREBASE_APP_ID,
      messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    };

/** False until `.env.local` is filled in. The shell still renders; signing in is skipped and the UI says so. */
export const isConfigured = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId);

export type AppCheckState = "enforced" | "debug" | "missing" | "skipped";

export interface Services {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
  ai: AI;
  appCheck: AppCheckState;
}

let services: Services | null = null;

function startAppCheck(app: FirebaseApp): AppCheckState {
  if (useEmulators) return "skipped";
  const siteKey = import.meta.env.VITE_RECAPTCHA_ENTERPRISE_SITE_KEY;
  if (import.meta.env.DEV) {
    // Local development only: a registered debug token (from a git-ignored env file, or printed in the console).
    (self as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN?: string | boolean }).FIREBASE_APPCHECK_DEBUG_TOKEN =
      import.meta.env.VITE_APPCHECK_DEBUG_TOKEN || true;
  } else if (!siteKey) {
    return "missing";
  }
  initializeAppCheck(app, {
    provider: new ReCaptchaEnterpriseProvider(siteKey || "local-development-only"),
    isTokenAutoRefreshEnabled: true,
  });
  return import.meta.env.DEV ? "debug" : "enforced";
}

/**
 * The temporary credits project, used ONLY for AI calls (the paid models). Development only: `import.meta.env.DEV` is a
 * build-time constant, so a production build removes this block and the values with it. Sign-in and Firestore never use it.
 */
const creditsConfig = import.meta.env.DEV
  ? {
      apiKey: import.meta.env.VITE_QUOTA_FIREBASE_API_KEY,
      authDomain: import.meta.env.VITE_QUOTA_FIREBASE_AUTH_DOMAIN,
      projectId: import.meta.env.VITE_QUOTA_FIREBASE_PROJECT_ID,
      appId: import.meta.env.VITE_QUOTA_FIREBASE_APP_ID,
      messagingSenderId: import.meta.env.VITE_QUOTA_FIREBASE_MESSAGING_SENDER_ID,
    }
  : null;

/**
 * Development only: `VITE_QUOTA_ROUTE_ALL=1` sends every cloud model class to the credits project, not just the deep one.
 * `import.meta.env.DEV` is a build-time constant, so a production build folds this to `false` and drops the variable.
 */
export const quotaRouteAll: boolean = import.meta.env.DEV ? import.meta.env.VITE_QUOTA_ROUTE_ALL === "1" : false;

/** True when the credits project is configured (development only). */
export const hasCreditsProject = Boolean(creditsConfig?.apiKey && creditsConfig.projectId && creditsConfig.appId);

/** The project id of the credits project, for the dev page and the build report. Not a secret. */
export const creditsProjectId: string | undefined = import.meta.env.DEV ? import.meta.env.VITE_QUOTA_FIREBASE_PROJECT_ID : undefined;

let creditsAi: AI | null = null;

/**
 * An AI instance on the credits project. Null when it is not configured.
 *
 * App Check's debug mode is one module-wide switch, not a per-app setting: once `startAppCheck` has turned it on for the
 * default app, every app on the page exchanges the SAME debug token, whatever provider it was given. So this app uses the
 * same debug mode, and that one token (VITE_APPCHECK_DEBUG_TOKEN, or the one printed in the console) must be registered in
 * BOTH projects' consoles (App Check > Apps > Manage debug tokens).
 */
export function getCreditsAI(): AI | null {
  // The DEV check is a build-time constant: a production build drops the rest of this function with it.
  if (!import.meta.env.DEV || !hasCreditsProject || !creditsConfig) return null;
  if (creditsAi) return creditsAi;
  const app = initializeApp(creditsConfig, "credits");
  initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider("local-development-only"), isTokenAutoRefreshEnabled: true });
  creditsAi = getAI(app, { backend: new GoogleAIBackend(), useLimitedUseAppCheckTokens: true });
  return creditsAi;
}

/** Firebase services, created once. Null when the app has no configuration yet. */
export function getServices(): Services | null {
  if (!isConfigured) return null;
  if (services) return services;
  const app = initializeApp(firebaseConfig);
  const appCheck = startAppCheck(app);
  const auth = getAuth(app);
  const db = initializeFirestore(app, {
    localCache: useEmulators ? memoryLocalCache() : persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
  });
  if (useEmulators) {
    connectAuthEmulator(auth, `http://${EMULATOR_HOST}:${EMULATOR_PORTS.auth}`, { disableWarnings: true });
    connectFirestoreEmulator(db, EMULATOR_HOST, EMULATOR_PORTS.firestore);
  }
  const ai = getAI(app, { backend: new GoogleAIBackend(), useLimitedUseAppCheckTokens: true });
  services = { app, auth, db, ai, appCheck };
  return services;
}
