import { Dialog } from "radix-ui";
import { X } from "lucide-react";
import { useCallback, useState } from "react";
import { useOmnibarRequest } from "@/shell/omnibar";
import { Omnibar } from "./Omnibar";

/** The ⌘K or "/" overlay: the same omnibar as Home, from any screen. Mounted once by the shell. */
export function OmnibarOverlay() {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState<string | undefined>();
  const [voice, setVoice] = useState(false);
  useOmnibarRequest(
    useCallback((r) => {
      setText(r.text);
      setVoice(Boolean(r.voice));
      setOpen(true);
    }, []),
  );
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-ink/30 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-[8vh] z-50 max-h-[84dvh] w-[min(760px,calc(100vw-24px))] -translate-x-1/2 overflow-y-auto rounded-sheet border border-line bg-paper p-5 shadow-float outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:slide-in-from-top-2 sm:p-6"
        >
          <Dialog.Title className="sr-only">Ask or add anything</Dialog.Title>
          <Dialog.Close aria-label="Close" className="absolute right-3 top-3 grid size-10 place-items-center rounded-full text-ink-2 hover:bg-surface-2">
            <X aria-hidden="true" className="size-5" />
          </Dialog.Close>
          <Omnibar autoFocus autoSubmit={text} voice={voice} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
