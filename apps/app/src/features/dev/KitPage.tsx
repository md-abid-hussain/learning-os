import { useState } from "react";
import { CountUp, GradientText, HoverBorderGradient, OmnibarInput, PulseBeam, Reveal, ShimmerLines, ShinyText, SpotlightCard, StreamText } from "@/components/fx";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { RouteChip, type RouteState } from "@/components/ui/route-chip";
import { useMotion } from "@/lib/motion";
import { useTitle } from "@/lib/useTitle";

const states: RouteState[] = [
  { kind: "device", detail: "Gemma 4 · fast · 1.8 s" },
  { kind: "device", detail: "Gemma 4 · 0.9 s", running: true },
  { kind: "cloud", detail: "Gemini · 142 calls left today" },
  { kind: "offline", detail: "2 queued" },
  { kind: "downloading", detail: "", percent: 62 },
];

const sample = "Round robin gives each process a fixed time slice, then moves it to the back of the queue.";

/** Development-only gallery of the design system (route `/dev/kit`, removed from production builds). */
export function Component() {
  useTitle("UI kit");
  const { level } = useMotion();
  const [n, setN] = useState(62);
  const [words, setWords] = useState(sample.length);
  return (
    <div className="flex flex-col gap-10">
      <Reveal as="header">
        <h1 className="font-serif text-h2">UI kit <GradientText>gallery</GradientText></h1>
        <p className="mt-2 text-ink-2">Motion level now: <b>{level}</b>. Change it in the account menu.</p>
      </Reveal>

      <section className="flex flex-col gap-3" aria-labelledby="k-route"><h2 id="k-route" className="text-[20px] font-semibold">Route chip</h2>
        <div className="flex flex-wrap gap-3">{states.map((s, i) => <RouteChip key={i} state={s} />)}</div>
        <div className="grid max-w-md gap-3"><PulseBeam active tone="device" /><PulseBeam active={false} tone="cloud" /></div>
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="k-btn"><h2 id="k-btn" className="text-[20px] font-semibold">Buttons and chips</h2>
        <div className="flex flex-wrap items-center gap-3"><Button>Continue</Button><Button variant="outline">Ask the tutor</Button><Button variant="ghost">Skip</Button><HoverBorderGradient>Build course</HoverBorderGradient>
          <Chip>Neutral</Chip><Chip tone="device">Device</Chip><Chip tone="cloud">Cloud</Chip><Chip tone="offline">Offline</Chip></div>
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="k-fx"><h2 id="k-fx" className="text-[20px] font-semibold">Motion wrappers</h2>
        <div className="max-w-xl"><OmnibarInput placeholders={["Paste your syllabus…","Drop a PDF…","Ask anything…"]} onChange={() => undefined} onSubmit={() => undefined} /></div>
        <div className="grid gap-4 md:grid-cols-3">
          <SpotlightCard>Spotlight card: move the pointer over it.</SpotlightCard>
          <SpotlightCard><div className="text-ink-2">Mastery</div><CountUp className="font-serif text-h2" value={n} suffix="%" /><div><Button size="sm" variant="outline" onClick={() => setN((v) => (v >= 90 ? 20 : v + 17))}>Change</Button></div></SpotlightCard>
          <SpotlightCard><ShimmerLines /><div className="mt-4"><ShinyText text="Reading your syllabus…" /></div></SpotlightCard>
        </div>
        <div className="max-w-xl rounded-card border border-line bg-surface p-5" aria-live="polite">
          <StreamText text={sample.slice(0, words)} />
          <div className="mt-3"><Button size="sm" variant="outline" onClick={() => setWords(words > 30 ? 0 : words + 30)}>Stream more</Button></div>
        </div>
      </section>
    </div>
  );
}
