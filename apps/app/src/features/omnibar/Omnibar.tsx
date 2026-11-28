import { Link2 } from "lucide-react";
import { useEffect, useState } from "react";
import { AskBox, Conversation, RecentThreads } from "@/agent";
import { hostOf } from "@/agent/refs";
import { isConfigured } from "@/auth/firebase";
import { OfflineNotice } from "@/components/ui/offline-notice";
import { SnapButton } from "@/features/snap/SnapButton";
import { useRuntime } from "@/kernel/runtime";
import { cn } from "@/lib/utils";
import { useOmnibar } from "./useOmnibar";

/**
 * "Ask or add anything", on Home and in the ⌘K overlay. A link, a dropped file or a pasted outline is handled at once;
 * anything else goes to the study agent, whose answer, cards and steps show below, with recent questions one click away.
 */
export function Omnibar({ autoFocus = false, autoSubmit, voice = false, className, micOnPhone = true }: { autoFocus?: boolean; autoSubmit?: string; voice?: boolean; className?: string; /** False on a screen that already has the phone bar's centre mic (Home), so a phone shows one mic, not two. */ micOnPhone?: boolean }) {
  const { agent, link, submit, addLink, askAboutLink, dismissLink, dropFile } = useOmnibar();
  const { online } = useRuntime();
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    if (autoSubmit) void submit(autoSubmit);
    // Once, when the overlay opens with a suggestion.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSubmit]);

  return (
    <div className={cn("flex flex-col gap-4", className)}>
      <div
        className={cn("rounded-[10px]", dragging && "outline-2 outline-offset-2 outline-ink outline-dashed")}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          const file = e.dataTransfer.files[0];
          if (!file) return;
          e.preventDefault();
          setDragging(false);
          void dropFile(file);
        }}
      >
        <AskBox agent={agent} label="Ask or add anything" placeholder="Ask, paste a link or outline, or drop a file" rows={2} hint="Uses your library and the web" autoFocus={autoFocus} onSubmit={(t) => void submit(t)} mic={{ autoStart: voice, className: cn(!micOnPhone && "max-sm:hidden") }}>
          <SnapButton className="size-8 rounded-[8px] border-0 bg-transparent" />
        </AskBox>
      </div>

      {!isConfigured && <p className="text-small text-ink-2">AI is not set up in this build, so nothing can answer yet.</p>}
      {!online && <OfflineNotice doing="Searching the web" then="Offline, answers come from your units and sources on this device." />}

      {link && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[12px] border border-line bg-surface px-4 py-3">
          <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-[8px] bg-surface-2 text-ink-2">
            <Link2 className="size-4" />
          </span>
          <div className="min-w-0 flex-[1_1_220px]">
            <p className="truncate text-body font-medium">{hostOf(link.url)}</p>
            <p className="truncate text-caption text-ink-2">{link.added ? "Added. Reading it now." : link.url}</p>
          </div>
          {!link.added && (
            <div className="ml-auto flex shrink-0 items-center gap-1.5">
              <button type="button" onClick={dismissLink} className="h-8 rounded-[8px] px-3 text-small font-medium text-ink-2 hover:bg-surface-2 hover:text-ink">
                Dismiss
              </button>
              <button type="button" onClick={() => void askAboutLink()} className="h-8 rounded-[8px] border border-line bg-surface px-3 text-small font-medium hover:bg-surface-2">
                Ask about it
              </button>
              <button type="button" onClick={() => void addLink()} className="h-8 rounded-[8px] bg-ink px-3 text-small font-medium text-surface hover:bg-ink/90">
                Add to library
              </button>
            </div>
          )}
        </div>
      )}

      <RecentThreads agent={agent} />
      <Conversation agent={agent} compact />
    </div>
  );
}
