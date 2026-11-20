import { useRef } from "react";

/**
 * Overlays here are controlled by state, not wrapped in a Radix Trigger, so Radix has no trigger to return focus
 * to. This remembers the element that had focus when the overlay mounted and puts focus back on it when it closes.
 */
export function useRestoreFocus() {
  const opener = useRef<HTMLElement | null>(null);
  if (opener.current === null && typeof document !== "undefined") {
    const active = document.activeElement;
    opener.current = active instanceof HTMLElement && active !== document.body ? active : null;
  }
  return (event: Event) => {
    event.preventDefault();
    const saved = opener.current;
    // The opener can be gone by now (a menu item that closed as it opened this overlay): fall back to the control marked
    // `data-focus-fallback` (the account button), and with no opener at all (a shortcut from the page body) to the Stage.
    const target = saved?.isConnected ? saved : saved ? document.querySelector<HTMLElement>("[data-focus-fallback]") : document.getElementById("stage");
    target?.focus();
  };
}
