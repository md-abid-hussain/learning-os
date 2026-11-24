import { useLiveQuery } from "dexie-react-hooks";
import { db, getKv, setKv } from "@/data/db";

/**
 * Google's "Search suggestions" for a grounded answer. Google Search grounding requires showing this HTML, as given,
 * wherever the grounded result is displayed. It is Google's own markup, so it goes into a sandboxed frame with no script
 * and no access to this page; links inside it open in a new tab.
 */
const key = (id: string) => `searchEntry:${id}`;

export const saveSearchEntry = (id: string, html: string | undefined): Promise<void> => (html ? setKv(key(id), html) : Promise.resolve());

export const removeSearchEntry = (id: string): Promise<void> => db.kv.delete(key(id));

export const readSearchEntry = (id: string): Promise<string | undefined> => getKv<string | undefined>(key(id), undefined);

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
