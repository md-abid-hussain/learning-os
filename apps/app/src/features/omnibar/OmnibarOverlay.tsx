import { Dialog } from "radix-ui";
import { X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router";
import { useOmnibarRequest } from "@/shell/omnibar";
import { Omnibar } from "./Omnibar";

/** The ⌘K or "/" overlay: the same omnibar as Home, from any screen. Mounted once by the shell. */
export function OmnibarOverlay() {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState<string | undefined>();
  const [voice, setVoice] = useState(false);
  // The agent opened a page ("quiz me on unit 2"): the overlay steps aside so the page shows.
  const { pathname } = useLocation();
  const opened = useRef(pathname);
  useEffect(() => {
    if (pathname !== opened.current) setOpen(false);
    opened.current = pathname;
  }, [pathname]);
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
          className="touch-44 fixed left-1/2 top-[max(8vh,4rem)] z-50 w-[min(760px,calc(100vw-24px))] -translate-x-1/2 outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:slide-in-from-top-2"
        >
          <Dialog.Title className="sr-only">Ask or add anything</Dialog.Title>
          {/* Its own spot, above the panel's top-right corner: overlaps nothing. Esc closes too. */}
          <Dialog.Close aria-label="Close" className="absolute -top-12 right-0 grid size-10 place-items-center rounded-full border border-line bg-paper text-ink shadow-card hover:bg-surface-2">
            <X aria-hidden="true" className="size-5" />
          </Dialog.Close>
          <div className="max-h-[calc(100dvh-max(8vh,4rem)-1rem)] overflow-y-auto rounded-sheet border border-line bg-paper p-3 shadow-float sm:p-4">
            <Omnibar autoFocus autoSubmit={text} voice={voice} />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
