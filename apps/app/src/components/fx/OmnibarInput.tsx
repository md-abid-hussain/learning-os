import { useEffect, useRef, type FormEvent, type ReactNode } from "react";
import { PlaceholdersAndVanishInput } from "./vendor/placeholders-and-vanish-input";
import { useMotion } from "@/lib/motion";

interface OmnibarInputProps {
  placeholders: string[];
  onChange: (value: string) => void;
  onSubmit: (value: string) => void;
  /** Focus the field when it mounts (the overlay). */
  autoFocus?: boolean;
  /** Buttons inside the pill, left of send (photo, mic). */
  actions?: ReactNode;
}

function submittedValue(form: HTMLFormElement): string {
  const input = form.querySelector("input");
  return input ? input.value : "";
}

/**
 * The omnibar input: Aceternity Placeholders and Vanish Input (rotating examples, text vanishes on submit). Under reduced
 * or off motion it is a plain labelled input with the first example as its placeholder. Photo, mic and send sit inside
 * the pill, right-aligned, in that order.
 */
export function OmnibarInput({ placeholders, onChange, onSubmit, autoFocus, actions }: OmnibarInputProps) {
  const { full } = useMotion();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (autoFocus) box.current?.querySelector("input")?.focus();
  }, [autoFocus]);
  if (!full) {
    return (
      <div ref={box}>
        <form
          className="relative h-14 sm:h-16"
          onSubmit={(e: FormEvent<HTMLFormElement>) => {
            e.preventDefault();
            onSubmit(submittedValue(e.currentTarget));
          }}
        >
          <input
            aria-label="Ask or add anything"
            placeholder={placeholders[0]}
            onChange={(e) => onChange(e.target.value)}
            className={`size-full rounded-full border border-line bg-surface pl-5 text-body text-ink shadow-card placeholder:text-ink-2 sm:pl-6 ${actions ? "pr-36" : "pr-16"}`}
          />
          <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1.5">
            {actions}
            <button type="submit" aria-label="Go" className="grid size-10 shrink-0 place-items-center rounded-full bg-ink text-paper">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M5 12l14 0" />
                <path d="M13 18l6 -6" />
                <path d="M13 6l6 6" />
              </svg>
            </button>
          </div>
        </form>
      </div>
    );
  }
  return (
    <div ref={box}>
      <PlaceholdersAndVanishInput
        placeholders={placeholders}
        actions={actions}
        onChange={(e) => onChange(e.target.value)}
        onSubmit={(e) => onSubmit(submittedValue(e.currentTarget))}
      />
    </div>
  );
}
