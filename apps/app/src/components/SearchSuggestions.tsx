import { useLiveQuery } from "dexie-react-hooks";
import { readSearchEntry } from "@/data/searchEntry";

export { readSearchEntry, removeSearchEntry, saveSearchEntry } from "@/data/searchEntry";

/**
 * Google's "Search suggestions" for a grounded answer. Google Search grounding requires showing this HTML, as given,
 * wherever the grounded result is displayed. It is Google's own markup, so it goes into a sandboxed frame with no script
 * and no access to this page; links inside it open in a new tab.
 */
/** The page for a frame: Google's markup, untouched, with links set to open in a new tab. */
export const entryDocument = (html: string): string => `<!doctype html><meta charset="utf-8"><base target="_blank"><style>html,body{margin:0;background:transparent}</style>${html}`;

export function SearchSuggestions({ html, className }: { html: string; className?: string }) {
  return (
    <iframe
      title="Google Search suggestions"
      sandbox="allow-popups allow-popups-to-escape-sandbox"
      srcDoc={entryDocument(html)}
      referrerPolicy="no-referrer"
      loading="lazy"
      scrolling="no"
      className={className ?? "h-14 w-full max-w-md border-0"}
    />
  );
}

/** The saved Search suggestions for a grounded record (a source or a tutor message), when it has any. */
export function StoredSearchSuggestions({ id, className }: { id: string; className?: string }) {
  const html = useLiveQuery(() => readSearchEntry(id), [id]);
  return html ? <SearchSuggestions html={html} className={className} /> : null;
}
