import type { RejectCode } from "@learning-os/kernel";
import { ArrowRight, Square } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { OmnibarInput, ShimmerLines } from "@/components/fx";
import { Markdown } from "@/components/content/Markdown";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { isConfigured } from "@/auth/firebase";
import { INTENTS, intentLabels } from "@/data/intent";
import { SnapButton } from "@/features/snap/SnapButton";
import { MicButton } from "@/features/voice/MicButton";
import { ResultChip } from "@/features/route";
import { classifyIntent } from "@/data/intent";
import { cn } from "@/lib/utils";
import { useOmnibar } from "./useOmnibar";

const PLACEHOLDERS = [
  "Ask or add anything…",
  "Paste a syllabus or a link…",
  "Make me a quiz on this week…",
  "What is round robin, simply?",
];

const REJECTIONS: Record<RejectCode, string> = {
  NEEDS_LOCAL_MODEL: "This needs the on-device model, which is not set up. Open Device and cloud (top right) to set it up.",
  TOO_LARGE_FOR_DEVICE: "That is too long for the on-device model. Turn the cloud on in Device and cloud.",
  CLOUD_LIMIT_REACHED: "Today's cloud allowance is used up. It starts again at midnight, or use this device.",
  OFFLINE: "You are offline and this needs the cloud. It will wait for a connection.",
  NEEDS_CLOUD_BUT_DEVICE_ONLY: "This needs the cloud, but device-only is on.",
};

const intentHint = {
  ask: "Answers here, with where it ran.",
  command: "Makes it in the answer, then you can keep it.",
  import: "Reads the page in the cloud, then summarises it.",
  syllabus: "Opens the course builder with your text.",
} as const;

/**
 * The "Ask or add anything" bar and everything under it: intent preview, the streamed answer with its route chip. One
 * component for Home and for the ⌘K overlay. All routing is real: rules, then the device model, then the Kernel.
 */
export function Omnibar({ autoFocus = false, autoSubmit, voice = false, className, micOnPhone = true }: { autoFocus?: boolean; autoSubmit?: string; voice?: boolean; className?: string; /** False on a screen that already has the phone bar's centre mic (Home), so a phone shows one mic, not two. */ micOnPhone?: boolean }) {
  const { state, answer, submit, choose, confirm, reset, stop } = useOmnibar();
  useEffect(() => {
    if (autoSubmit) void submit(autoSubmit);
    // Once, when the overlay opens with a suggestion.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSubmit]);
  const [draft, setDraft] = useState("");
  const [micNote, setMicNote] = useState("");
  const live = useMemo(() => classifyIntent(draft), [draft]);
  const busy = answer.status === "preparing" || answer.status === "streaming";
  const showAnswer = state.phase === "running" || answer.status !== "idle";

  return (
    <div className={cn("flex flex-col gap-4", className)}>
      <div onKeyDownCapture={(e) => e.key === "Escape" && state.phase !== "idle" && reset()}>
        <OmnibarInput
          placeholders={PLACEHOLDERS}
          onChange={setDraft}
          onSubmit={(v) => void submit(v)}
          autoFocus={autoFocus}
          actions={
            <>
              <SnapButton className="size-10 border-0 bg-transparent" />
              <MicButton
                label="Speak your question"
                autoStart={voice}
                field={{ value: draft, set: setDraft }}
                className={cn("size-10 border-0 [&:not([aria-pressed=true])]:bg-transparent", !micOnPhone && "max-sm:hidden")}
                onStatus={setMicNote}
              />
            </>
          }
        />
      </div>

      <div className={cn("text-small text-ink-2", "empty:hidden")} aria-live="polite">
        {micNote && <span className="block">{micNote}</span>}
        {state.phase === "classifying" && <span>Reading this on your device…</span>}
        {state.phase === "idle" && live && draft && (
          <span className="inline-flex flex-wrap items-center gap-2">
            <Chip tone="device">{intentLabels[live.intent]}</Chip>
            {live.reason}.
          </span>
        )}
      </div>

      {state.phase === "preview" && (
        <div className="flex flex-col gap-3 rounded-card border border-line bg-surface p-5 shadow-card">
          <div className="text-small text-ink-2">
            {state.reason}. Treat this as:
          </div>
          <div role="radiogroup" aria-label="Treat this as" className="flex flex-wrap gap-2">
            {INTENTS.map((i) => (
              <button
                key={i}
                type="button"
                role="radio"
                aria-checked={state.intent === i}
                onClick={() => choose(i)}
                className={cn(
                  "inline-flex h-10 items-center rounded-full border px-4 text-small font-medium transition-colors",
                  state.intent === i ? "border-ink bg-ink text-paper" : "border-line bg-surface hover:bg-surface-2",
                )}
              >
                {intentLabels[i]}
              </button>
            ))}
          </div>
          <p className="line-clamp-3 rounded-control bg-surface-2 p-3 text-small text-ink-2">{state.text}</p>
          <p className="text-small text-ink-2">{intentHint[state.intent]}</p>
          <div className="flex gap-3">
            <Button onClick={confirm} autoFocus>
              Go <ArrowRight aria-hidden="true" className="size-4" />
            </Button>
            <Button variant="ghost" onClick={reset}>
              Cancel
            </Button>
          </div>
        </div>
      )}

      {showAnswer && (
        <section aria-label="Answer" className="flex flex-col gap-3 rounded-card border border-line bg-surface p-5 shadow-card">
          <div className="flex items-start justify-between gap-3">
            <p className="text-small text-ink-2">{state.text}</p>
            {busy && (
              <Button variant="outline" size="sm" onClick={stop}>
                <Square aria-hidden="true" className="size-3.5" /> Stop
              </Button>
            )}
          </div>
          {!isConfigured && (
            <p className="text-body text-ink-2">AI is not set up in this build, so nothing can answer yet. Add the Firebase settings to apps/app/.env.local.</p>
          )}
          {isConfigured && answer.status === "preparing" && (
            <>
              <p className="text-small text-ink-2">{answer.plannedTarget === "device" ? "Thinking on this device…" : "Asking the cloud…"}</p>
              <ShimmerLines />
            </>
          )}
          {(answer.status === "streaming" || answer.status === "done" || answer.status === "interrupted") && (
            <div aria-live="polite" className="text-body leading-7">
              <Markdown>{answer.text}</Markdown>
              {answer.status === "interrupted" && <span className="text-ink-2"> (stopped)</span>}
            </div>
          )}
          {answer.status === "queued" && <p className="text-body text-ink-2">Saved for when you are online. It runs by itself and shows in Device and cloud.</p>}
          {answer.status === "failed" && (
            <p className="text-body text-danger">{answer.rejected ? REJECTIONS[answer.rejected] : "That did not work. Try again, or check Device and cloud."}</p>
          )}
          {answer.sources.length > 0 && (
            <ul className="flex flex-wrap gap-2" aria-label="Sources">
              {answer.sources.map((s) => (
                <li key={s.uri}>
                  <a href={s.uri} target="_blank" rel="noreferrer noopener" className="inline-flex items-center rounded-full border border-line px-3 py-1 text-small hover:bg-surface-2">
                    {s.title ?? new URL(s.uri).hostname}
                  </a>
                </li>
              ))}
            </ul>
          )}
          {answer.trace && (
            <div className="flex flex-wrap items-center gap-3">
              <ResultChip trace={answer.trace} />
              <Button variant="ghost" size="sm" onClick={reset}>
                Ask something else
              </Button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
