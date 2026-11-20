import { useId, useRef, useState, type FormEvent } from "react";
import { Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";

/** The Google "G" mark, drawn to Google's branding guidelines. Brand colours are the one place hex is allowed. */
export function GoogleMark({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 18 18" className={className ?? "size-[18px]"}>
      <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.9c1.7-1.57 2.7-3.88 2.7-6.62Z" />
      <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.9-2.26c-.8.54-1.84.86-3.06.86-2.34 0-4.33-1.58-5.04-3.7H.96v2.33A9 9 0 0 0 9 18Z" />
      <path fill="#FBBC05" d="M3.96 10.72A5.4 5.4 0 0 1 3.68 9c0-.6.1-1.18.28-1.72V4.95H.96A9 9 0 0 0 0 9c0 1.45.35 2.83.96 4.05l3-2.33Z" />
      <path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58C13.46.9 11.43 0 9 0A9 9 0 0 0 .96 4.95l3 2.33C4.67 5.16 6.66 3.58 9 3.58Z" />
    </svg>
  );
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const isEmail = (value: string) => EMAIL.test(value.trim());

interface EmailFieldProps {
  /** Runs with a valid address. A rejected promise shows nothing here: the caller shows its own state. */
  onSubmit(email: string): Promise<void>;
  submitLabel?: string;
  busyLabel?: string;
  initialValue?: string;
  /** Block-level primary button, as on the sign-in card. */
  disabled?: boolean;
  /** Where focus returns when the person picks "Use a different email". */
  inputRef?: React.Ref<HTMLInputElement>;
  autoFocus?: boolean;
  /** An error the caller found after submit (for example "not the address the link was sent to"). Shown like a field error. */
  externalError?: string | null;
}

/**
 * The Email field with its button. An invalid address shows "Enter an email address, like you@example.com."
 * and moves focus to the field. Enter in the field submits.
 */
export function EmailForm({ onSubmit, submitLabel = "Email me a sign-in link", busyLabel = "Sending…", initialValue = "", disabled, inputRef, autoFocus, externalError }: EmailFieldProps) {
  const id = useId();
  const [value, setValue] = useState(initialValue);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const local = useRef<HTMLInputElement | null>(null);
  const shown = error ?? externalError ?? null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!isEmail(value)) {
      setError("Enter an email address, like you@example.com.");
      local.current?.focus();
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await onSubmit(value.trim());
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-3">
      <Field data-invalid={shown ? true : undefined}>
        <FieldLabel htmlFor={id}>Email</FieldLabel>
        <Input
          id={id}
          ref={(node) => {
            local.current = node;
            if (typeof inputRef === "function") inputRef(node);
            else if (inputRef) (inputRef as React.RefObject<HTMLInputElement | null>).current = node;
          }}
          type="email"
          autoFocus={autoFocus}
          inputMode="email"
          autoComplete="email"
          placeholder="you@example.com"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          aria-invalid={shown ? true : undefined}
          aria-describedby={shown ? `${id}-error` : undefined}
          className="h-10 pointer-coarse:h-11"
        />
        {shown && (
          <FieldError id={`${id}-error`} role="alert">
            {shown}
          </FieldError>
        )}
      </Field>
      <Button type="submit" size="lg" className="h-10 w-full pointer-coarse:h-11" disabled={disabled || busy} aria-busy={busy}>
        {busy && <Spinner aria-hidden />}
        {busy ? busyLabel : submitLabel}
      </Button>
    </form>
  );
}

/** "Check your email": shown in place of the sign-in card (or the guest dialog body) once a link is sent. */
export function CheckYourEmail({
  email,
  onResend,
  onDifferent,
  headingRef,
  showHeading = true,
}: {
  email: string;
  onResend(): void;
  onDifferent(): void;
  headingRef?: React.Ref<HTMLHeadingElement>;
  /** A dialog already shows "Check your email" as its title, so it hides this one. */
  showHeading?: boolean;
}) {
  return (
    <div className="space-y-4">
      <div aria-hidden className="grid size-12 place-items-center rounded-full bg-run-cloud-bg text-run-cloud">
        <Mail className="size-6" />
      </div>
      <div className="space-y-2">
        {showHeading && (
          <h2 ref={headingRef} tabIndex={-1} className="font-display text-title-m font-semibold outline-none">
            Check your email
          </h2>
        )}
        <p className="text-body text-muted-foreground">
          We sent a sign-in link to <strong className="font-semibold text-foreground">{email}</strong>. Open it on this device to finish signing in.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" onClick={onResend} className="pointer-coarse:h-11">
          Resend link
        </Button>
        <Button variant="ghost" size="sm" onClick={onDifferent} className="pointer-coarse:h-11">
          Use a different email
        </Button>
      </div>
    </div>
  );
}
