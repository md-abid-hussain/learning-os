import { Mic, Plus, Sparkles } from "lucide-react";
import { Reveal, GradientText, RotatingText, SignalBorder, SpotlightCard } from "@/components/fx";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { useTitle } from "@/lib/useTitle";
import { openOmnibar } from "@/shell/omnibar";

/**
 * PLACEHOLDER Home, drawn to board 1 so the shell has real content to sit around. P2 (features/home and features/omnibar)
 * replaces this file: the omnibar here is a button that asks the shell to open it, not a working input.
 */
const examples = [
  "Paste your semester syllabus, a link, or ask anything about your courses…",
  "Drop a PDF of the week 4 lecture…",
  "Make me a quiz on process scheduling…",
];
const starters = ["Paste a syllabus", "Import a link", "Ask my library", "Talk to a tutor", "Snap a question"];

export function Component() {
  useTitle();
  return (
    <div className="relative flex flex-col gap-7 md:gap-8">
      <div aria-hidden="true" className="bg-aurora-fallback pointer-events-none absolute inset-x-0 -top-10 -z-10 h-72" />
      <Reveal as="header">
        <h1 className="max-w-[900px] font-serif text-h2 md:text-h1">
          What are we <GradientText>learning</GradientText> today?
        </h1>
      </Reveal>

      <Reveal index={1}>
        <SignalBorder className="max-w-[960px]">
          <div className="flex min-h-[60px] items-center gap-3 px-4 py-2 md:min-h-[76px] md:gap-4 md:px-[22px]">
            <Sparkles aria-hidden="true" className="size-[22px] shrink-0 text-ink-2" />
            <button
              type="button"
              onClick={() => openOmnibar()}
              className="min-w-0 flex-1 truncate text-left text-body text-ink-2 md:text-[18px]"
              aria-label="Ask or add anything"
            >
              <RotatingText items={examples} />
            </button>
            <Chip tone="device" className="hidden text-caption min-[900px]:inline-flex">Reads on device</Chip>
            <Button variant="outline" size="icon" aria-label="Speak" className="hidden md:inline-flex" onClick={() => openOmnibar({ voice: true })}>
              <Mic />
            </Button>
            <Button size="icon" aria-label="Add" onClick={() => openOmnibar()}>
              <Plus />
            </Button>
          </div>
        </SignalBorder>
      </Reveal>

      <Reveal index={2} className="flex flex-wrap gap-2.5">
        {starters.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => openOmnibar()}
            className="inline-flex h-10 items-center rounded-full border border-line bg-surface px-3.5 text-small font-medium transition-colors hover:bg-surface-2"
          >
            {s}
          </button>
        ))}
      </Reveal>

      <div className="mt-2 grid gap-4 sm:grid-cols-2 sm:gap-6 min-[1100px]:grid-cols-[1.2fr_1fr_1fr]">
        <Reveal index={3} className="sm:col-span-2 min-[1100px]:col-span-1">
          <SpotlightCard className="flex h-full min-h-[240px] flex-col gap-3 p-6 sm:p-7 sm:p-7">
            <div className="text-small tracking-[0.04em] text-ink-2">UP NEXT · EXAM IN 9 DAYS</div>
            <div className="font-serif text-[34px] leading-[38px]">Process scheduling</div>
            <div className="text-body text-ink-2">Operating Systems · Unit 3 of 8</div>
            <div className="mt-2 flex flex-wrap gap-2.5">
              <Chip>12 cards due</Chip>
              <Chip>Weak: round robin</Chip>
            </div>
            <div className="flex-1" />
            <div className="mt-5 flex flex-wrap gap-3">
              <Button>Continue</Button>
              <Button variant="outline">Ask the tutor</Button>
            </div>
          </SpotlightCard>
        </Reveal>
        <Reveal index={4}>
          <SpotlightCard className="flex h-full min-h-[240px] flex-col gap-5 p-6 sm:p-7">
            <div className="text-small tracking-[0.04em] text-ink-2">RUNNING</div>
            <div>
              <div className="flex items-center justify-between gap-4 text-body leading-6">
                <span>Computer Networks · unit 4 of 8</span>
                <Chip tone="cloud" className="py-0.5">Cloud</Chip>
              </div>
              <div className="mt-3 h-1.5 rounded-full bg-surface-2"><div className="h-1.5 w-1/2 rounded-full" style={{ background: "var(--signal)" }} /></div>
            </div>
            <div>
              <div className="flex items-center justify-between gap-4 text-body leading-6">
                <span>Indexing 3 sources</span>
                <Chip tone="device" className="py-0.5">Device</Chip>
              </div>
              <div className="mt-3 h-1.5 rounded-full bg-surface-2"><div className="h-1.5 w-4/5 rounded-full bg-device" /></div>
            </div>
            <div className="mt-auto text-small text-ink-2">Keeps going while Learning OS is open.</div>
          </SpotlightCard>
        </Reveal>
        <Reveal index={5}>
          <SpotlightCard className="flex h-full min-h-[240px] flex-col gap-3 p-6 sm:p-7">
            <div className="text-small tracking-[0.04em] text-ink-2">SUGGESTED FOR YOU</div>
            {["Build a revision quiz for the Operating Systems exam", "Turn today's lecture page into flashcards", "Two captures are waiting from the extension"].map((t) => (
              <div key={t} className="rounded-[10px] bg-paper px-4 py-3 text-body">{t}</div>
            ))}
          </SpotlightCard>
        </Reveal>
      </div>
    </div>
  );
}
