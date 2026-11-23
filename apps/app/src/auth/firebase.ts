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

/*
 * Same pattern and the same env vars as apps/web/src/firebase.ts (same Firebase project), without the AI Logic and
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
  services = { app, auth, db, appCheck };
  return services;
}
