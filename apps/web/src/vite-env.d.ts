/// <reference types="vite/client" />
interface ImportMetaEnv {
  readonly VITE_FIREBASE_API_KEY?: string;
  readonly VITE_FIREBASE_AUTH_DOMAIN?: string;
  readonly VITE_FIREBASE_PROJECT_ID?: string;
  readonly VITE_FIREBASE_APP_ID?: string;
  readonly VITE_FIREBASE_MESSAGING_SENDER_ID?: string;
  readonly VITE_RECAPTCHA_ENTERPRISE_SITE_KEY?: string;
  readonly VITE_APPCHECK_DEBUG_TOKEN?: string;
  /** "true" connects Authentication and Firestore to the local emulators and skips App Check. */
  readonly VITE_USE_EMULATORS?: string;
  /** Emulator ports when they differ from firebase.json (auth 9099, firestore 8080). */
  readonly VITE_EMULATOR_AUTH_PORT?: string;
  readonly VITE_EMULATOR_FIRESTORE_PORT?: string;
  /** The temporary credits project that serves the paid models. Development only; ignored by a production build. */
  readonly VITE_QUOTA_FIREBASE_API_KEY?: string;
  readonly VITE_QUOTA_FIREBASE_AUTH_DOMAIN?: string;
  readonly VITE_QUOTA_FIREBASE_PROJECT_ID?: string;
  readonly VITE_QUOTA_FIREBASE_APP_ID?: string;
  readonly VITE_QUOTA_FIREBASE_MESSAGING_SENDER_ID?: string;
  /** A debug token registered in the credits project's App Check. This IS a secret. */
  readonly VITE_QUOTA_APPCHECK_DEBUG_TOKEN?: string;
  /** "true" exposes developer-only routes (the Kernel lab) in a production build. */
  readonly VITE_ENABLE_DEV_ROUTES?: string;
}
