import { registerSW } from "virtual:pwa-register";
import { createUpdater } from "./updater";

/**
 * Registers the service worker in a production build only. Development and emulator runs (`vite`, `vite --mode emulators`)
 * never register one, so hot reload and the dev-only routes behave as before. Calls `onNeedRefresh` when a new version is
 * waiting; the returned function activates it and reloads this tab only (see updater.ts).
 */
export function registerServiceWorker(onNeedRefresh: () => void): (() => Promise<void>) | undefined {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return undefined;
  return createUpdater((options) => registerSW(options), onNeedRefresh);
}
