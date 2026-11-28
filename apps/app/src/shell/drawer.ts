import { useSyncExternalStore } from "react";

/**
 * Whether the navigation drawer is open (design-approved.md §3: below 1100 px the sidebar is a drawer with labels, opened
 * from the top bar's menu button). One tiny store so the button and the drawer need no shared parent.
 */
let open = false;
const listeners = new Set<() => void>();

export function setDrawerOpen(next: boolean): void {
  if (open === next) return;
  open = next;
  for (const l of listeners) l();
}

export function useDrawerOpen(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => open,
    () => false,
  );
}
