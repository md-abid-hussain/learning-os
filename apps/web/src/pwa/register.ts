import { registerSW } from "virtual:pwa-register";

/**
 * Registers the service worker in a production build only. Development and emulator runs (`vite`, `vite --mode emulators`)
 * never register one, so hot reload and the dev-only routes behave as before. Calls `onNeedRefresh` when a new version is
 * waiting; the returned function activates it and reloads this tab only.
 *
 * When one tab activates the new worker, every open tab sees the controller change. The library would then reload them all,
 * including a tab where someone is mid-question. So only the tab that asked for the reload reloads; the others are told again
 * that a new version is ready.
 */
export function registerServiceWorker(onNeedRefresh: () => void): (() => Promise<void>) | undefined {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return undefined;
  let reloadRequested = false;
  const update = registerSW({
    onNeedRefresh,
    onNeedReload: () => {
      if (reloadRequested) window.location.reload();
      else onNeedRefresh();
    },
  });
  return () => {
    reloadRequested = true;
    return update(true);
  };
}
