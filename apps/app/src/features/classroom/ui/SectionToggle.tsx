import { cn } from "@/lib/utils";

export interface SectionOption<T extends string> {
  id: T;
  label: string;
}

/**
 * One section of a class at a time, chosen with tinted pills (a group of toggle buttons, one pressed). A class page used to be a
 * single long scroll of six panels; this keeps each one short and the page the same height as you move between them.
 */
export function SectionToggle<T extends string>({ label, options, value, onChange }: { label: string; options: readonly SectionOption<T>[]; value: T; onChange(id: T): void }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={value === o.id}
          onClick={() => onChange(o.id)}
          className={cn(
            "h-9 rounded-full border px-3.5 text-small font-medium transition-colors",
            value === o.id ? "border-cloud bg-cloud-soft text-cloud" : "border-line text-ink-2 hover:bg-surface-2",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
