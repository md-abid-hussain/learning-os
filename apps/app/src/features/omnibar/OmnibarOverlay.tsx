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
        <Dialog.Overlay className="fixed inset-0 z-40 bg-[rgb(10_11_13/0.4)] data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:duration-[120ms]" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-[max(8vh,4rem)] z-50 flex max-h-[calc(100dvh-max(8vh,4rem)-1rem)] w-[min(640px,calc(100vw-32px))] -translate-x-1/2 flex-col overflow-hidden rounded-[12px] border border-line bg-surface shadow-[0_12px_32px_rgb(16_17_20/0.12),0_1px_3px_rgb(16_17_20/0.08)] outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:duration-[120ms]"
        >
          <div className="flex h-12 shrink-0 items-center justify-between border-b border-line pl-4 pr-2">
            <Dialog.Title className="text-h3">Ask anything</Dialog.Title>
            <Dialog.Close aria-label="Close" className="grid size-8 place-items-center rounded-[8px] text-ink-2 hover:bg-surface-2 hover:text-ink">
              <X aria-hidden="true" className="size-4" />
            </Dialog.Close>
          </div>
          <div className="min-h-0 overflow-y-auto p-4">
            <Omnibar autoFocus autoSubmit={text} voice={voice} />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
