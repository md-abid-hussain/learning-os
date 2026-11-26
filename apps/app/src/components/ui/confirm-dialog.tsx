import { AlertDialog } from "radix-ui";
import { Button } from "@/components/ui/button";

/**
 * A confirmation that states its consequence. Focus starts on the safe choice (`keep`), Escape and the overlay cancel,
 * and focus goes back to the button that opened it. Used before leaving a class, removing a person or deleting audio.
 */
export function ConfirmDialog({ open, onOpenChange, title, body, keep = "Keep it", confirm, onConfirm }: { open: boolean; onOpenChange(open: boolean): void; title: string; body: string; keep?: string; confirm: string; onConfirm(): void }) {
  return (
    <AlertDialog.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-50 bg-ink/40" />
        <AlertDialog.Content className="touch-44 fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 space-y-4 rounded-card border border-line bg-paper p-6 shadow-float">
          <AlertDialog.Title className="font-serif text-h3">{title}</AlertDialog.Title>
          <AlertDialog.Description className="text-small text-ink-2">{body}</AlertDialog.Description>
          <div className="flex flex-wrap justify-end gap-2">
            <AlertDialog.Cancel asChild>
              <Button variant="outline" size="sm">{keep}</Button>
            </AlertDialog.Cancel>
            <AlertDialog.Action asChild>
              <Button size="sm" onClick={onConfirm}>{confirm}</Button>
            </AlertDialog.Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
