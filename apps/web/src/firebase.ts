import { initializeApp, type FirebaseApp } from "firebase/app";
import { CustomProvider, initializeAppCheck, ReCaptchaEnterpriseProvider } from "firebase/app-check";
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
 * Every build-time value is read as `import.meta.env.NAME` directly, never through an alias such as `const env = import.meta.env`:
 * Vite replaces and dead-code-removes the direct form, while an alias inlines the whole env object into the public bundle.
 */

/**
 * Local emulator mode: Authentication and Firestore talk to the Firebase Emulator Suite
 * (ports from firebase.json), App Check is skipped, and no real project is needed.
 * Turn it on with `VITE_USE_EMULATORS=true`, or run `pnpm --filter @learning-os/web dev:emulators`.
 */
const emulatorsRequested = import.meta.env.VITE_USE_EMULATORS === "true" || import.meta.env.MODE === "emulators";

// A production build must never talk to local emulators. vite.config.ts refuses to build with this set; this is the backstop.
if (import.meta.env.PROD && emulatorsRequested) {
  throw new Error("Emulator mode is for development only. Unset VITE_USE_EMULATORS and rebuild.");
}

/** Development only: `import.meta.env.DEV` is a build-time constant, so every emulator branch is removed from a production bundle. */
export const useEmulators = import.meta.env.DEV && emulatorsRequested;

const EMULATOR_HOST = "127.0.0.1";
/** Ports from firebase.json. Override them (for example when another emulator already holds 8080) with VITE_EMULATOR_AUTH_PORT and VITE_EMULATOR_FIRESTORE_PORT. */
const EMULATOR_PORTS = {
  auth: Number(import.meta.env.VITE_EMULATOR_AUTH_PORT) || 9099,
  firestore: Number(import.meta.env.VITE_EMULATOR_FIRESTORE_PORT) || 8080,
};
/** The `demo-` prefix tells the emulators this is not a real project, so nothing can reach one. */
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

/** False until the developer has filled in `.env.local`. The app then shows the setup screen. */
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
    // Local development only: a registered debug token stands in for attestation.
    // The token comes from a git-ignored env file, or is generated and printed in the console.
    (self as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN?: string | boolean }).FIREBASE_APPCHECK_DEBUG_TOKEN =
      import.meta.env.VITE_APPCHECK_DEBUG_TOKEN || true;
  } else if (!siteKey) {
    // Firebase AI Logic enforces App Check, so AI calls will be rejected without it.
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
const creditsDebugToken = import.meta.env.DEV ? import.meta.env.VITE_QUOTA_APPCHECK_DEBUG_TOKEN : undefined;

/** True when the credits project is configured (development only). */
export const hasCreditsProject = Boolean(creditsConfig?.apiKey && creditsConfig.projectId && creditsConfig.appId && creditsDebugToken);

/** The project id of the credits project, for the dev page and the build report. Not a secret. */
export const creditsProjectId: string | undefined = import.meta.env.DEV ? import.meta.env.VITE_QUOTA_FIREBASE_PROJECT_ID : undefined;

let creditsAi: AI | null = null;

/**
 * An AI instance on the credits project, with its own App Check. The SDK's debug token is one global value shared by every
 * app on the page, so this app does not use it: a custom provider exchanges the credits project's own debug token for an
 * App Check token with the same call the SDK makes. Null when the credits project is not configured.
 */
export function getCreditsAI(): AI | null {
  // The DEV check is a build-time constant: a production build drops the rest of this function with it.
  if (!import.meta.env.DEV || !hasCreditsProject || !creditsConfig || !creditsDebugToken) return null;
  if (creditsAi) return creditsAi;
  const { apiKey, projectId, appId } = creditsConfig;
  const app = initializeApp(creditsConfig, "credits");
  initializeAppCheck(app, {
    provider: new CustomProvider({
      getToken: async () => {
        const url = `https://firebaseappcheck.googleapis.com/v1/projects/${projectId}/apps/${appId}:exchangeDebugToken?key=${apiKey}`;
        const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ debug_token: creditsDebugToken }) });
        if (!response.ok) throw new Error(`App Check rejected the credits project's debug token (HTTP ${response.status}). Register it in that project's console.`);
        const body = (await response.json()) as { token: string; ttl?: string };
        const seconds = Number.parseInt(body.ttl ?? "3600", 10) || 3600;
        return { token: body.token, expireTimeMillis: Date.now() + seconds * 1000 };
      },
    }),
    isTokenAutoRefreshEnabled: true,
  });
  creditsAi = getAI(app, { backend: new GoogleAIBackend(), useLimitedUseAppCheckTokens: true });
  return creditsAi;
}

/** Firebase services, created once. Returns null when the app has no configuration yet. */
export function getServices(): Services | null {
  if (!isConfigured) return null;
  if (services) return services;
  const app = initializeApp(firebaseConfig);
  const appCheck = startAppCheck(app); // must run before any Firebase AI Logic call
  const auth = getAuth(app);
  const db = initializeFirestore(app, {
    // Emulator data is wiped on restart, so a persistent cache would only show stale documents.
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
