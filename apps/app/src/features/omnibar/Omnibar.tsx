import { Link2 } from "lucide-react";
import { useEffect, useState } from "react";
import { AskBox, Conversation, RecentThreads } from "@/agent";
import { hostOf } from "@/agent/refs";
import { isConfigured } from "@/auth/firebase";
import { Button } from "@/components/ui/button";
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
        className={cn("rounded-card transition-shadow", dragging && "ring-2 ring-cloud ring-offset-2 ring-offset-paper")}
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
        <AskBox agent={agent} label="Ask or add anything" placeholder="Ask, paste a link or outline, or drop a file" autoFocus={autoFocus} onSubmit={(t) => void submit(t)} mic={{ autoStart: voice, className: cn(!micOnPhone && "max-sm:hidden") }}>
          <SnapButton className="size-9 border-0 bg-transparent" />
        </AskBox>
      </div>

      {!isConfigured && <p className="text-small text-ink-2">AI is not set up in this build, so nothing can answer yet.</p>}
      {!online && <OfflineNotice doing="Searching the web" then="Offline, answers come from your units and sources on this device." />}

      {link && (
        <div className="flex flex-col gap-3 rounded-card border border-line bg-surface p-4 shadow-card">
          <p className="flex items-center gap-2 text-small">
            <Link2 aria-hidden="true" className="size-4 text-cloud" />
            <span className="font-medium">{hostOf(link.url)}</span>
            <span className="truncate text-ink-2">{link.url}</span>
          </p>
          {link.added ? (
            <p className="text-small text-ink-2">Added. It is being read in the Jobs tray.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => void addLink()}>
                Add to library
              </Button>
              <Button size="sm" variant="outline" onClick={() => void askAboutLink()}>
                Ask about it
              </Button>
              <Button size="sm" variant="ghost" onClick={dismissLink}>
                Dismiss
              </Button>
            </div>
          )}
        </div>
      )}

      <RecentThreads agent={agent} />
      <Conversation agent={agent} />
    </div>
  );
}
