import { useEffect } from "react";
import { toast } from "sonner";
import { registerServiceWorker } from "./register";

const TOAST_ID = "app-update";

/** Registers the service worker and, when a new version is waiting, shows a persistent toast. It never reloads on its own. */
export function UpdatePrompt() {
  useEffect(() => {
    const reload = registerServiceWorker(() => {
      toast("A new version is ready.", {
        id: TOAST_ID,
        duration: Infinity,
        closeButton: true,
        action: { label: "Reload", onClick: () => void reload?.() },
      });
    });
  }, []);
  return null;
}
