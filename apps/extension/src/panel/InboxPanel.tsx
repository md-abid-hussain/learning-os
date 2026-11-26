import { useEffect, useState } from "react";
import { INBOX_KEY, loadInbox, removeCapture, updateInbox } from "../capture/inbox";
import type { Capture } from "../capture/types";
import { continueUrl } from "./PagePanel";

const when = (at: number) => new Date(at).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

/** The captures kept on this device. The app pulls them from here; the panel can still search and ask about any of them. */
export function InboxPanel({ onOpen }: { onOpen: (id: string) => void }) {
  const [list, setList] = useState<Capture[] | null>(null);
  /** The capture whose Remove was pressed once: the second press removes it, so a stray tap does not drop a page. */
  const [armed, setArmed] = useState<string | null>(null);

  useEffect(() => {
    const refresh = () => void loadInbox().then(setList);
    refresh();
    const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === "local" && changes[INBOX_KEY]) refresh();
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  }, []);

  if (list === null) return null;
  if (list.length === 0)
    return (
      <section className="card">
        <strong>No captures yet</strong>
        <p className="small muted">Capture a page and it waits here until you continue in the app. It stays on this device.</p>
      </section>
    );

  return (
    <ul className="list" aria-label="Captured pages">
      {list.map((c) => (
        <li key={c.id} className="card">
          <strong>{c.title}</strong>
          <span className="small muted">
            {new URL(c.url).hostname} · {when(c.capturedAt)} · {c.handedOffAt ? "In your Library" : "Waiting"}
          </span>
          <div className="row">
            <button onClick={() => onOpen(c.id)}>Ask</button>
            <a className="linkbutton" href={continueUrl(c.id)} target="_blank" rel="noreferrer">
              {c.handedOffAt ? "Open in the app" : "Continue in the app"}
            </a>
            <button
              className={armed === c.id ? "danger" : undefined}
              onClick={() => (armed === c.id ? void updateInbox((l) => removeCapture(l, c.id)).then(() => setArmed(null)) : setArmed(c.id))}
              onBlur={() => setArmed((now) => (now === c.id ? null : now))}
              aria-label={armed === c.id ? `Sure? Remove ${c.title}` : `Remove ${c.title}`}
            >
              {armed === c.id ? "Sure? Remove" : "Remove"}
            </button>
          </div>
        </li>
      ))}
    </ul>
  );
}
