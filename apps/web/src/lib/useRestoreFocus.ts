import { useRef } from "react";

/**
 * Overlays here are controlled by state, not wrapped in a Radix Trigger, so Radix has no trigger to return focus to.
 * The opener is captured when the overlay opens (`onOpenAutoFocus`: focus has not moved yet) and used once when it
 * closes. The content components render even while closed, so this must not capture at render time.
 */
export function useRestoreFocus() {
  const opener = useRef<HTMLElement | null>(null);
  return {
    onOpenAutoFocus() {
      const active = document.activeElement;
      opener.current = active instanceof HTMLElement && active !== document.body ? active : null;
    },
    onCloseAutoFocus(event: Event) {
      event.preventDefault();
      const saved = opener.current;
      opener.current = null;
      // The opener can be gone by now (a menu item that closed as it opened this overlay): fall back to the control marked
      // `data-focus-fallback` (the account button), and with no opener at all (a shortcut from the page body) to the Stage.
      const target = saved?.isConnected
        ? saved
        : saved
          ? document.querySelector<HTMLElement>("[data-focus-fallback]")
          : document.getElementById("stage");
      target?.focus();
    },
  };
}
