import { useEffect, useId, useMemo, useRef, useState } from "react";

export interface Command {
  id: string;
  label: string;
  hint?: string;
  run(): void;
}

export const PALETTE_ID = "command-palette";

/**
 * Command palette built on the native modal <dialog>: the browser provides the focus trap,
 * Escape handling, the inert page and focus return, so none of that is re-implemented here.
 */
export function CommandPalette({ commands }: { commands: Command[] }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const listId = useId();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? commands.filter((c) => c.label.toLowerCase().includes(q)) : commands;
  }, [commands, query]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        const dialog = dialogRef.current;
        if (dialog && !dialog.open) dialog.showModal();
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => setActive(0), [query]);

  const choose = (command: Command | undefined) => {
    if (!command) return;
    dialogRef.current?.close();
    command.run();
  };

  return (
    <dialog
      ref={dialogRef}
      id={PALETTE_ID}
      className="palette"
      aria-labelledby={titleId}
      onClose={() => setQuery("")}
      {...({ closedby: "any" } as object)}
    >
      <h2 id={titleId}>Command palette</h2>
      <input
        autoFocus
        type="text"
        role="combobox"
        aria-expanded="true"
        aria-controls={listId}
        aria-activedescendant={matches[active] ? `${listId}-${matches[active].id}` : undefined}
        aria-label="Search commands"
        placeholder="Go to, or do something…"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setActive((i) => Math.min(i + 1, matches.length - 1));
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setActive((i) => Math.max(i - 1, 0));
          } else if (event.key === "Enter") {
            event.preventDefault();
            choose(matches[active]);
          }
        }}
      />
      <ul id={listId} role="listbox" aria-label="Commands">
        {matches.length === 0 && <li className="hint" style={{ padding: "10px 12px" }}>No matching command.</li>}
        {matches.map((command, index) => (
          <li key={command.id} role="presentation">
            <button
              type="button"
              role="option"
              id={`${listId}-${command.id}`}
              aria-selected={index === active}
              tabIndex={-1}
              onClick={() => choose(command)}
            >
              <span>{command.label}</span>
              {command.hint && <span className="hint">{command.hint}</span>}
            </button>
          </li>
        ))}
      </ul>
    </dialog>
  );
}
