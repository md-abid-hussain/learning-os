type RegisterOptions = { onNeedRefresh: () => void; onNeedReload: () => void };
type Register = (options: RegisterOptions) => (reloadPage?: boolean) => Promise<void>;

/**
 * The "new version" flow for one tab. Activating the waiting worker makes every open tab see a controller change, and the
 * library would reload them all, including one where someone is mid-question. So:
 * - the tab that clicked Reload reloads itself when the new worker takes control;
 * - any other tab is told again that a new version is ready, and its own Reload reloads at once (the worker is already active,
 *   so there is nothing left to wait for, and asking the library would do nothing).
 */
export function createUpdater(register: Register, onNeedRefresh: () => void): () => Promise<void> {
  let reloadRequested = false;
  let alreadyActivated = false;
  const update = register({
    onNeedRefresh,
    onNeedReload: () => {
      if (reloadRequested) {
        window.location.reload();
        return;
      }
      alreadyActivated = true;
      onNeedRefresh();
    },
  });
  return async () => {
    if (alreadyActivated) {
      window.location.reload();
      return;
    }
    reloadRequested = true;
    await update(true);
  };
}
