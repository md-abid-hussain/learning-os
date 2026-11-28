import { useId, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * The controls of the approved New course mockup that the shared kit does not have (design-approved.md §4, §5): an on/off
 * switch, a settings row and choice pills. Token names only, so they follow the foundation's values.
 */

/** An on/off switch, 40 × 24. */
export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cn("flex h-6 w-10 shrink-0 rounded-full p-0.5 transition-colors", checked ? "justify-end bg-ink" : "justify-start bg-line")}
    >
      <span className="size-5 rounded-full bg-surface shadow-[0_1px_2px_rgb(16_17_20/0.2)]" />
    </button>
  );
}

/** A row of a settings panel: the label and a line under it on the left, the control on the right; wraps when narrow. */
export function SettingRow({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  const id = useId();
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 px-4 py-3.5" role="group" aria-labelledby={id}>
      <div className="flex min-w-0 flex-[1_1_200px] flex-col gap-0.5">
        <span id={id} className="text-body font-medium">
          {label}
        </span>
        {hint ? <span className="text-caption text-ink-2">{hint}</span> : null}
      </div>
      {children}
    </div>
  );
}

/** Choice pills (the mockup's Kind of course): a radio group of outlined pills; the chosen one is filled ink. Wraps. */
export function PillChoice<T extends string>({ label, value, options, onChange }: { label: string; value: T | null; options: readonly { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map((o, i) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on || (value === null && i === 0) ? 0 : -1}
            onClick={() => onChange(o.value)}
            onKeyDown={(e) => {
              const d = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
              if (!d) return;
              e.preventDefault();
              const j = (i + d + options.length) % options.length;
              onChange(options[j]!.value);
              (e.currentTarget.parentElement?.children[j] as HTMLElement | undefined)?.focus();
            }}
            className={cn("inline-flex h-[30px] items-center whitespace-nowrap rounded-[7px] border px-2.5 text-small font-medium transition-colors", on ? "border-ink bg-ink text-surface" : "border-line bg-surface text-ink hover:bg-surface-2")}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
