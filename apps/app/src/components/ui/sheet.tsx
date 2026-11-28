import { X } from "lucide-react";
import { Dialog } from "radix-ui";
import { useRef, type ComponentProps } from "react";
import { cn } from "@/lib/utils";

export const Sheet = Dialog.Root;
export const SheetTrigger = Dialog.Trigger;
export const SheetClose = Dialog.Close;
export const SheetTitle = Dialog.Title;
export const SheetDescription = Dialog.Description;

/** Side or bottom sheet on Radix Dialog (focus trap, Escape, labelled). Used for routing detail and jobs. */
export function SheetContent({
  className,
  children,
  side = "right",
  onOpenAutoFocus,
  onCloseAutoFocus,
  hideClose = false,
  ...props
}: ComponentProps<typeof Dialog.Content> & { side?: "right" | "bottom" | "left"; /** The content brings its own close button. */ hideClose?: boolean }) {
  // A sheet opened from a button the page controls (no SheetTrigger) would drop focus to the page on close: give it back to whatever opened it.
  const opener = useRef<HTMLElement | null>(null);
  return (
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-40 bg-[rgb(10_11_13/0.4)] data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0" />
      <Dialog.Content
        className={cn(
          "fixed z-50 flex flex-col gap-4 bg-surface p-6 shadow-float outline-none data-[state=open]:animate-in data-[state=closed]:animate-out",
          // Right sheets float 8 px in from the edges with 12 px corners (design-approved.md §4, docs/redesign/mockups/RouteDetails).
          side === "right" &&
            "inset-y-2 right-2 w-[min(440px,calc(100vw-16px))] rounded-[12px] border border-line data-[state=open]:slide-in-from-right data-[state=closed]:slide-out-to-right",
          side === "left" &&
            "inset-y-0 left-0 w-[min(280px,100vw)] border-r border-line data-[state=open]:slide-in-from-left data-[state=closed]:slide-out-to-left",
          side === "bottom" &&
            "inset-x-0 bottom-0 max-h-[85dvh] rounded-t-sheet border-t border-line data-[state=open]:slide-in-from-bottom data-[state=closed]:slide-out-to-bottom",
          className,
        )}
        onOpenAutoFocus={(e) => {
          opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
          onOpenAutoFocus?.(e);
        }}
        onCloseAutoFocus={(e) => {
          onCloseAutoFocus?.(e);
          if (!e.defaultPrevented && opener.current?.isConnected) {
            e.preventDefault();
            opener.current.focus();
          }
        }}
        {...props}
      >
        {children}
        {!hideClose && <Dialog.Close
          aria-label="Close"
          className="absolute right-3 top-3 grid size-8 place-items-center rounded-[8px] text-ink-2 hover:bg-surface-2 hover:text-ink pointer-coarse:size-11"
        >
          <X aria-hidden="true" className="size-4" />
        </Dialog.Close>}
      </Dialog.Content>
    </Dialog.Portal>
  );
}
