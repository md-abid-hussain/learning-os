import { cn } from "@/lib/utils";

/**
 * A segmented control (approved design §4): a `surface-2` track with 2 px padding; the selected segment is `surface` with a
 * 1 px shadow, the others `ink-2`. 28 px tall; every label stays on one line.
 */
export function Segmented<T extends string>({ label, options, value, onChange, className }: { label: string; options: readonly { value: T; label: string }[]; value: T; onChange(value: T): void; className?: string }) {
  return (
    <div role="radiogroup" aria-label={label} className={cn("inline-flex h-7 shrink-0 items-center rounded-[8px] bg-surface-2 p-0.5", className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "inline-flex h-6 items-center whitespace-nowrap rounded-[6px] px-2.5 text-caption font-medium focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ink",
            value === o.value ? "bg-surface text-ink shadow-[0_1px_2px_rgb(16_17_20/.08)]" : "text-ink-2 hover:text-ink",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
