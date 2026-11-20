import { useEffect, useId, useState } from "react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { EditResult } from "./useDraft";

/**
 * A text field that edits the draft as you type. The draft is checked against the pack format on every change; one that
 * would break it (an empty field) is refused, and the field keeps what you typed and says why, so you can carry on.
 */
export function EditableText({ label, value, onCommit, multiline = false, hint, rows, disabled, describedBy }: { label: string; value: string; onCommit(next: string): EditResult; multiline?: boolean; hint?: string; rows?: number; disabled?: boolean; describedBy?: string }) {
  const id = useId();
  const [text, setText] = useState(value);
  const [error, setError] = useState<string | null>(null);
  // The draft changed under the field (another option was removed, a version was swapped in): show it, unless a refused edit is being kept.
  useEffect(() => {
    setText((current) => (current === value ? current : value));
    setError(null);
  }, [value]);
  const change = (next: string) => {
    setText(next);
    const result = next.trim() === "" ? ({ ok: false, message: "This can't be empty." } as const) : onCommit(next);
    setError(result.ok ? null : result.message);
  };
  const props = { id, value: text, disabled, "aria-invalid": error ? true : undefined, "aria-describedby": [error ? `${id}-e` : "", hint ? `${id}-h` : "", describedBy ?? ""].filter(Boolean).join(" ") || undefined };
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="text-body font-medium">
        {label}
      </label>
      {multiline ? <Textarea {...props} rows={rows} onChange={(e) => change(e.target.value)} className="min-h-24" /> : <Input {...props} onChange={(e) => change(e.target.value)} />}
      {hint && (
        <p id={`${id}-h`} className="text-caption text-muted-foreground">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-e`} role="alert" className="text-caption text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
