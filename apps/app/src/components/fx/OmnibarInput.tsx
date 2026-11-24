import { useEffect, useRef, type FormEvent } from "react";
import { PlaceholdersAndVanishInput } from "./vendor/placeholders-and-vanish-input";
import { useMotion } from "@/lib/motion";

interface OmnibarInputProps {
  placeholders: string[];
  onChange: (value: string) => void;
  onSubmit: (value: string) => void;
  /** Focus the field when it mounts (the overlay). */
  autoFocus?: boolean;
}

function submittedValue(form: HTMLFormElement): string {
  const input = form.querySelector("input");
  return input ? input.value : "";
}

/**
 * The omnibar input: Aceternity Placeholders and Vanish Input (rotating examples, text vanishes on submit). Under reduced
 * or off motion it is a plain labelled input with the first example as its placeholder.
 */
export function OmnibarInput({ placeholders, onChange, onSubmit, autoFocus }: OmnibarInputProps) {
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
          className="size-full rounded-full border border-line bg-surface pl-5 pr-16 text-body text-ink placeholder:text-ink-2 sm:pl-12 sm:text-[18px]"
        />
        <button type="submit" aria-label="Go" className="absolute right-3 top-1/2 size-10 -translate-y-1/2 rounded-full bg-ink text-paper">
          →
        </button>
      </form>
      </div>
    );
  }
  return (
    <div ref={box}>
    <PlaceholdersAndVanishInput
      placeholders={placeholders}
      onChange={(e) => onChange(e.target.value)}
      onSubmit={(e) => onSubmit(submittedValue(e.currentTarget))}
    />
    </div>
  );
}
