import { useEffect, useSyncExternalStore } from "react";

export interface PageTitle {
  title: string;
  /** The parent shown before the title in the top bar ("Courses" › "QA Engineer"). */
  crumb?: string;
  /** Where the crumb goes when clicked ("Classroom" back to the class). Absent: the crumb is plain text. */
  crumbTo?: string;
}

let current: PageTitle = { title: "" };
const listeners = new Set<() => void>();

function publish(next: PageTitle): void {
  if (next.title === current.title && next.crumb === current.crumb && next.crumbTo === current.crumbTo) return;
  current = next;
  for (const l of listeners) l();
}

/**
 * Sets the document title ("Library · Learning OS") so screen readers and the tab strip follow route changes, and the
 * title (with an optional crumb) the top bar shows (design-approved.md §3).
 */
export function useTitle(title?: string, crumb?: string, crumbTo?: string): void {
  useEffect(() => {
    document.title = title ? `${title} · Learning OS` : "Learning OS";
    publish({ title: title ?? "", crumb, crumbTo });
  }, [title, crumb, crumbTo]);
}

/** The current page's title and crumb, for the top bar. */
export function usePageTitle(): PageTitle {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
    () => current,
  );
}
