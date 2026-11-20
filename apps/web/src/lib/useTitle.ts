import { useEffect } from "react";

/** Each screen names the tab, so a screen reader and the history list say where you are. */
export function useTitle(title: string) {
  useEffect(() => {
    document.title = `${title} · Learning OS`;
  }, [title]);
}
