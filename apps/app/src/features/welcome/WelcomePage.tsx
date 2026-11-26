import { ChevronDown, Cloud, Cpu, ShieldCheck } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { AuroraBackdrop, GradientText, HoverBorderGradient, InView, SpotlightCard } from "@/components/fx";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/toaster";
import { ProductMark, Wordmark } from "@/shell/ProductMark";
import { useTitle } from "@/lib/useTitle";
import { cn } from "@/lib/utils";
import { FAQ, FEATURES, STEPS } from "./content";
import { markEntered } from "./entered";
import { HeroOmnibar } from "./HeroOmnibar";
import { DeviceCheck } from "./DeviceCheck";
import { RouteDemo } from "./RouteDemo";

/** The front door: outside the shell. Choosing guest or sign in records `los.entered` so `/` opens Home from then on. */
export function Component() {
  useTitle();
  const navigate = useNavigate();
  const go = (to: string) => () => {
    void markEntered().then(() => navigate(to));
  };
  const asGuest = go("/");
  const signIn = go("/sign-in");

  return (
    <div className="min-h-dvh bg-paper text-ink">
      <a href="#welcome-main" className="absolute left-4 top-4 z-50 -translate-y-20 rounded-control bg-ink px-4 py-2 text-paper focus:translate-y-0">
        Skip to content
      </a>
      <header className="sticky top-0 z-30 border-b border-line/60 bg-paper/80 backdrop-blur">
        <div className="mx-auto flex h-16 w-full max-w-[1120px] items-center justify-between px-4 sm:px-8">
          <Link to="/welcome" className="flex items-center gap-2.5" aria-label="Learning OS">
            <ProductMark />
            <Wordmark />
          </Link>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={signIn}>
              Sign in
            </Button>
            <Button size="sm" onClick={asGuest} className="hidden sm:inline-flex">
              Continue as guest
            </Button>
          </div>
        </div>
      </header>

      <main id="welcome-main" tabIndex={-1} className="outline-none">
        <section className="relative isolate overflow-hidden">
          <AuroraBackdrop className="absolute inset-0 -z-10" />
          <div className="mx-auto flex w-full max-w-[1120px] flex-col items-center gap-8 px-4 pb-20 pt-16 text-center sm:px-8 sm:pb-28 sm:pt-24">
            <InView y={10}>
              <span className="inline-flex items-center gap-2 rounded-full border border-line bg-surface/70 px-3.5 py-1.5 font-mono text-mono text-ink-2">
                <span aria-hidden="true" className="size-1.5 rounded-full bg-device" /> Gemma 4 on your device · Gemini in the cloud
              </span>
            </InView>
            <InView index={1}>
              <h1 className="max-w-[860px] font-serif text-[44px] leading-[1.02] tracking-[-0.02em] sm:text-[76px]">
                Paste your syllabus. <GradientText>Get a course.</GradientText>
              </h1>
            </InView>
            <InView index={2}>
              <p className="max-w-[600px] text-body text-ink-2 sm:text-[18px] sm:leading-7">
                A course, a tutor that cites your own material, and practice, built from what you already have. The tutor answers on your device when it can, and in the cloud when it can't.
              </p>
            </InView>
            <InView index={3} className="w-full max-w-[640px]">
              <HeroOmnibar />
            </InView>
            <InView index={4} className="flex flex-col items-center gap-3 sm:flex-row">
              <HoverBorderGradient onClick={asGuest} className="h-12 px-6 text-body">
                Continue as guest
              </HoverBorderGradient>
              <Button variant="outline" onClick={signIn} className="h-12 px-6">
                Sign in
              </Button>
            </InView>
            <InView index={5} className="w-full max-w-[560px] rounded-card border border-line bg-surface/70 p-5 text-left backdrop-blur">
              <RouteDemo />
            </InView>
          </div>
        </section>

        <Section id="how" eyebrow="How it works" title="Three steps, no setup.">
          <ol className="grid gap-4 md:grid-cols-3">
            {STEPS.map((s, i) => (
              <li key={s.title} className="contents">
                <InView index={i} className="h-full">
                  <div className="flex h-full flex-col gap-3 rounded-card border border-line bg-surface p-6">
                    <span className="grid size-9 place-items-center rounded-full bg-ink font-mono text-mono text-paper">{i + 1}</span>
                    <h3 className="font-serif text-[26px] leading-8">{s.title}</h3>
                    <p className="text-small text-ink-2">{s.body}</p>
                  </div>
                </InView>
              </li>
            ))}
          </ol>
        </Section>

        <Section id="hybrid" eyebrow="Hybrid AI" title="Two models, one tutor.">
          <div className="grid gap-4 md:grid-cols-2">
            <InView className="h-full">
              <article className="flex h-full flex-col gap-3 rounded-card border border-line bg-device-soft p-6">
                <Cpu aria-hidden="true" className="size-6 text-device" />
                <h3 className="font-serif text-[26px] leading-8 text-device">On your device</h3>
                <p className="text-small text-ink">
                  Chrome's built-in Gemma 4 tutors for free and offline on capable devices: desktop Chrome 158 or later with the Gemma 4 flag, and about 3 GB of GPU memory recommended. On-device answers are in English.
                </p>
              </article>
            </InView>
            <InView index={1} className="h-full">
              <article className="flex h-full flex-col gap-3 rounded-card border border-line bg-cloud-soft p-6">
                <Cloud aria-hidden="true" className="size-6 text-cloud" />
                <h3 className="font-serif text-[26px] leading-8 text-cloud">In the cloud</h3>
                <p className="text-small text-ink">Gemini builds your course once, and answers when your device can't, or when you ask in another language. Other devices use the cloud automatically.</p>
              </article>
            </InView>
          </div>
          <InView className="mt-4 rounded-card border border-line bg-surface p-6">
            <DeviceCheck />
          </InView>
          <InView className="mt-4 rounded-card border border-line bg-surface p-6">
            <div className="grid items-center gap-6 md:grid-cols-2">
              <p className="text-body text-ink-2">Every AI call goes through one Kernel built on Firebase AI Logic, and the route chip tells you where each answer ran.</p>
              <RouteDemo />
            </div>
          </InView>
        </Section>

        <Section id="features" eyebrow="What you get" title="Made for studying, not chatting.">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f, i) => (
              <InView key={f.title} index={i % 3} className="h-full">
                <SpotlightCard className="h-full">
                  <h3 className="mb-2 text-body font-medium">{f.title}</h3>
                  <p className="text-small text-ink-2">{f.body}</p>
                </SpotlightCard>
              </InView>
            ))}
          </div>
        </Section>

        <Section id="privacy" eyebrow="Privacy" title="Plain about what happens to your work.">
          <InView>
            <div className="flex flex-col gap-4 rounded-card border border-line bg-surface p-6 sm:flex-row sm:items-start sm:gap-6 sm:p-8">
              <ShieldCheck aria-hidden="true" className="size-7 shrink-0 text-device" />
              <ul className="flex flex-col gap-3 text-body text-ink-2">
                <li>Study material is not treated as private. Answers from the cloud send the relevant text to Gemini through Firebase AI Logic.</li>
                <li>Your progress is saved on your device first, then synced to your account.</li>
                <li>Original files stay on the device you added them from.</li>
                <li>In a classroom workspace, its teachers can see progress.</li>
              </ul>
            </div>
          </InView>
        </Section>

        <Section id="faq" eyebrow="Questions" title="Before you start.">
          <InView>
            <div className="mx-auto flex max-w-[760px] flex-col divide-y divide-line rounded-card border border-line bg-surface">
              {FAQ.map((f) => (
                <Faq key={f.q} q={f.q} a={f.a} />
              ))}
            </div>
          </InView>
        </Section>

        <section className="relative isolate overflow-hidden border-t border-line">
          <div aria-hidden="true" className="bg-aurora-fallback absolute inset-0 -z-10" />
          <div className="mx-auto flex w-full max-w-[1120px] flex-col items-center gap-6 px-4 py-20 text-center sm:px-8 sm:py-28">
            <InView>
              <h2 className="font-serif text-[40px] leading-[1.05] tracking-[-0.01em] sm:text-[56px]">Start with a syllabus.</h2>
            </InView>
            <InView index={1}>
              <p className="max-w-[480px] text-body text-ink-2">No account needed. Sign in any time to keep your work across devices.</p>
            </InView>
            <InView index={2} className="flex flex-col items-center gap-3 sm:flex-row">
              <HoverBorderGradient onClick={asGuest} className="h-12 px-6 text-body">
                Continue as guest
              </HoverBorderGradient>
              <Button variant="outline" onClick={signIn} className="h-12 px-6">
                Sign in
              </Button>
            </InView>
          </div>
        </section>
      </main>

      <Toaster />
      <footer className="border-t border-line py-8 text-center text-small text-ink-2">Learning OS · built with Firebase AI Logic, Gemma 4 and Gemini</footer>
    </div>
  );
}

function Section({ id, eyebrow, title, children }: { id: string; eyebrow: string; title: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="mx-auto w-full max-w-[1120px] px-4 py-14 sm:px-8 sm:py-20">
      <InView className="mb-8 flex flex-col gap-2 sm:mb-12">
        <span className="font-mono text-mono uppercase tracking-[0.14em] text-ink-2">{eyebrow}</span>
        <h2 id={`${id}-h`} className="font-serif text-[34px] leading-[1.05] tracking-[-0.01em] sm:text-[48px]">
          {title}
        </h2>
      </InView>
      {children}
    </section>
  );
}

/** Collapsed by default; the answer's height animates with grid rows so nothing below jumps. */
function Faq({ q, a }: { q: string; a: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <h3>
        <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="flex min-h-14 w-full items-center justify-between gap-4 px-5 py-3 text-left text-body font-medium">
          {q}
          <ChevronDown aria-hidden="true" className={cn("size-5 shrink-0 text-ink-2 transition-transform duration-200", open && "rotate-180")} />
        </button>
      </h3>
      <div className={cn("grid transition-[grid-template-rows] duration-200", open ? "grid-rows-[1fr]" : "grid-rows-[0fr]")} inert={!open}>
        <p className="overflow-hidden px-5 text-small text-ink-2">
          <span className="block pb-4">{a}</span>
        </p>
      </div>
    </div>
  );
}
