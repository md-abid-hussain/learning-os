/// <reference types="vite/client" />
interface ImportMetaEnv {
  readonly VITE_FIREBASE_API_KEY?: string;
  readonly VITE_FIREBASE_AUTH_DOMAIN?: string;
  readonly VITE_FIREBASE_PROJECT_ID?: string;
  readonly VITE_FIREBASE_APP_ID?: string;
  readonly VITE_FIREBASE_MESSAGING_SENDER_ID?: string;
  /** Development build only: a debug token registered in the project's App Check. A secret; never in a production build. */
  readonly VITE_APPCHECK_DEBUG_TOKEN?: string;
  /** Where "Save to library" sends the learner: the web app's address. */
  readonly VITE_WEB_APP_URL?: string;
}
