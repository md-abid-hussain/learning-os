import { useEffect } from "react";

/** Sets the document title ("Library · Learning OS") so screen readers and the tab strip follow route changes. */
export function useTitle(title?: string): void {
  useEffect(() => {
    document.title = title ? `${title} · Learning OS` : "Learning OS";
  }, [title]);
}
