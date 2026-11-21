import { useCallback, useLayoutEffect } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";

/**
 * Overlays (palette, dialogs, sheets, panels) keep the route underneath and add a query parameter, so Back
 * closes them. Opening pushes a history entry; closing goes back when this overlay pushed it, and otherwise
 * (a reload or a pasted link) just removes the parameter.
 */
export function useOverlay(name: string, value = "1") {
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const open = params.get(name) === value;
  const flag = `overlay:${name}`;

  // A modal hides the rest of the page from assistive technology. If focus is still on something in the page (a heading
  // the app focused after navigating, or the button that opened it) the browser warns that a focused element was hidden.
  // Letting go of that focus as the overlay opens, before the modal hides the page, avoids it; the modal then takes focus.
  useLayoutEffect(() => {
    if (!open) return;
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body && !active.closest("[role=dialog]")) active.blur();
  }, [open]);

  const setOpen = useCallback(
    (next: boolean) => {
      const search = new URLSearchParams(location.search);
      if (next) {
        search.set(name, value);
        navigate({ pathname: location.pathname, search: search.toString() }, { state: { ...(location.state as object | null), [flag]: true } });
      } else if ((location.state as Record<string, unknown> | null)?.[flag]) {
        navigate(-1);
      } else {
        search.delete(name);
        navigate({ pathname: location.pathname, search: search.toString() }, { replace: true, state: location.state });
      }
    },
    [location.pathname, location.search, location.state, name, value, flag, navigate],
  );

  /** Close the overlay and go somewhere else, replacing the overlay's history entry. */
  const closeAndGo = useCallback((to: string) => navigate(to, { replace: true }), [navigate]);

  return { open, setOpen, closeAndGo };
}
