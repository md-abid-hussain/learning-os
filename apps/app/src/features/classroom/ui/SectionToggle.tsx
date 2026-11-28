import { useRef } from "react";
import { cn } from "@/lib/utils";

export interface SectionOption<T extends string> {
  id: T;
  label: string;
}

/** The ids that tie a tab to the panel it controls. */
export const tabId = (idBase: string, id: string) => `${idBase}-tab-${id}`;
export const panelId = (idBase: string) => `${idBase}-panel`;

/**
 * One section of a class at a time, chosen with tinted pills. It is a tablist: one tab per section, the chosen one selected and in
 * the tab order (roving tabindex), Left and Right (and Home and End) move to a tab and select it. The page puts the matching
 * section in a `role="tabpanel"` whose id is `panelId(idBase)` and which is labelled by `tabId(idBase, value)`.
 */
export function SectionToggle<T extends string>({ label, options, value, onChange, idBase }: { label: string; options: readonly SectionOption<T>[]; value: T; onChange(id: T): void; idBase: string }) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const move = (to: number) => {
    const next = options[(to + options.length) % options.length]!;
    onChange(next.id);
    refs.current[next.id]?.focus();
  };
  const onKeyDown = (e: React.KeyboardEvent, index: number) => {
    if (e.key === "ArrowRight") move(index + 1);
    else if (e.key === "ArrowLeft") move(index - 1);
    else if (e.key === "Home") move(0);
    else if (e.key === "End") move(options.length - 1);
    else return;
    e.preventDefault();
  };
  return (
    <div role="tablist" aria-label={label} className="flex gap-0.5 overflow-x-auto overflow-y-hidden border-b border-line">
      {options.map((o, i) => (
        <button
          key={o.id}
          ref={(el) => {
            refs.current[o.id] = el;
          }}
          type="button"
          role="tab"
          id={tabId(idBase, o.id)}
          aria-selected={value === o.id}
          aria-controls={panelId(idBase)}
          tabIndex={value === o.id ? 0 : -1}
          onClick={() => onChange(o.id)}
          onKeyDown={(e) => onKeyDown(e, i)}
          className={cn(
            "-mb-px h-10 shrink-0 border-b-2 px-2.5 text-small font-medium transition-colors",
            value === o.id ? "border-ink text-ink" : "border-transparent text-ink-2 hover:text-ink",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
