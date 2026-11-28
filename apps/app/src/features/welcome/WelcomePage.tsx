import { ChevronDown, Cloud, Laptop, ShieldCheck } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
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

const card = "rounded-[12px] border border-line bg-surface";
const wrap = "mx-auto w-full max-w-[1120px] px-[clamp(16px,4vw,32px)]";
const big = "h-10 px-[18px] text-body";

/**
 * The front door (docs/redesign/mockups/Welcome): outside the shell, calm and still. Choosing guest or sign in records
 * `los.entered` so `/` opens Home from then on. Every product statement comes from content.ts or is a tracked claim.
 */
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
      <a href="#welcome-main" className="absolute left-4 top-4 z-50 -translate-y-20 rounded-[8px] bg-ink px-4 py-2 text-surface focus:translate-y-0">
        Skip to content
      </a>
      <header className="sticky top-0 z-30 border-b border-line bg-paper">
        <div className={cn(wrap, "flex h-16 items-center justify-between gap-3")}>
          <Link to="/welcome" className="flex h-9 min-w-0 items-center gap-2.5" aria-label="Learning OS">
            <ProductMark />
            <Wordmark />
          </Link>
          <div className="flex shrink-0 items-center gap-2">
            <Button variant="ghost" onClick={signIn} className="text-ink-2">
              Sign in
            </Button>
            <Button onClick={asGuest}>Continue as guest</Button>
          </div>
        </div>
      </header>

      <main id="welcome-main" tabIndex={-1} className="outline-none">
        <section aria-labelledby="hero-h">
          <div className={cn(wrap, "flex flex-col items-center gap-7 pb-[clamp(64px,8vw,104px)] pt-[clamp(56px,7vw,88px)] text-center")}>
            <span className="inline-flex h-[26px] items-center gap-2 whitespace-nowrap rounded-[8px] border border-line bg-surface px-2.5 text-small text-ink-2">
              <span aria-hidden="true" className="size-1.5 rounded-full bg-device" /> Gemma 4 on your device, Gemini in the cloud
            </span>
            <h1 id="hero-h" className="max-w-[900px] text-balance text-[clamp(40px,5vw,64px)] font-semibold leading-[1.05] tracking-[-0.035em]">
              Paste your syllabus. Get a course.
            </h1>
            <p className="max-w-[600px] text-pretty text-[16px] leading-[26px] text-ink-2">
              A course, a tutor that cites your own material, and practice, built from what you already have. The tutor answers on your device when it can, and in the cloud when it can't.
            </p>
            <div className="w-full max-w-[640px]">
              <HeroOmnibar />
            </div>
            <div className="flex flex-wrap justify-center gap-2.5">
              <Button onClick={asGuest} className={big}>
                Continue as guest
              </Button>
              <Button variant="outline" onClick={signIn} className={big}>
                Sign in
              </Button>
            </div>
            <RouteDemo divider className={cn(card, "w-full max-w-[560px] px-[18px] py-4")} />
          </div>
        </section>

        <Section id="how" title="Three steps, no setup." ruled>
          <ol className="grid grid-cols-[repeat(auto-fit,minmax(min(200px,100%),1fr))] gap-4">
            {STEPS.map((s, i) => (
              <li key={s.title} className={cn(card, "flex flex-col gap-2 p-5")}>
                <span className="text-caption font-medium text-ink-2">Step {i + 1}</span>
                <h3 className="text-h3 font-semibold">{s.title}</h3>
                <p className="text-small leading-5 text-ink-2">{s.body}</p>
              </li>
            ))}
          </ol>
        </Section>

        <Section id="hybrid" title="Two models, one tutor.">
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(300px,100%),1fr))] gap-4">
              <article className={cn(card, "flex flex-col gap-2.5 p-5")}>
                <span className="grid size-8 place-items-center rounded-[8px] bg-device-soft text-device">
                  <Laptop aria-hidden="true" className="size-[17px]" strokeWidth={1.75} />
                </span>
                <h3 className="text-h3 font-semibold">On your device</h3>
                <p className="text-small leading-5 text-ink-2">
                  Chrome's built-in Gemma 4 tutors for free and offline on capable devices: desktop Chrome 158 or later with the Gemma 4 flag, and about 3 GB of GPU memory recommended. On-device answers are in English.
                </p>
              </article>
              <article className={cn(card, "flex flex-col gap-2.5 p-5")}>
                <span className="grid size-8 place-items-center rounded-[8px] bg-cloud-soft text-cloud">
                  <Cloud aria-hidden="true" className="size-[17px]" strokeWidth={1.75} />
                </span>
                <h3 className="text-h3 font-semibold">In the cloud</h3>
                <p className="text-small leading-5 text-ink-2">Gemini builds your course once, and answers when your device can't, or when you ask in another language. Other devices use the cloud automatically.</p>
              </article>
            </div>
            <DeviceCheck className={cn(card, "p-5")} />
            <div className={cn(card, "flex flex-wrap items-center gap-x-8 gap-y-5 p-5")}>
              <p className="min-w-0 flex-[1_1_260px] text-body leading-[22px] text-ink-2">Every AI call goes through one Kernel built on Firebase AI Logic, and the route chip tells you where each answer ran.</p>
              <RouteDemo className="min-w-0 flex-[1_1_340px]" />
            </div>
          </div>
        </Section>

        <Section id="features" title="Made for studying, not chatting.">
          <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(300px,100%),1fr))] gap-4">
            {FEATURES.map((f) => (
              <li key={f.title} className={cn(card, "flex flex-col gap-1.5 px-5 py-[18px]")}>
                <h3 className="text-body font-medium">{f.title}</h3>
                <p className="text-small leading-5 text-ink-2">{f.body}</p>
              </li>
            ))}
          </ul>
        </Section>

        <Section id="privacy" title="Plain about what happens to your work.">
          <div className={cn(card, "flex flex-wrap items-start gap-x-5 gap-y-4 p-6")}>
            <span className="grid size-8 shrink-0 place-items-center rounded-[8px] bg-surface-2 text-ink-2">
              <ShieldCheck aria-hidden="true" className="size-[17px]" strokeWidth={1.75} />
            </span>
            <ul className="flex min-w-0 flex-[1_1_320px] list-disc flex-col gap-2 pl-[18px] text-body leading-[22px] text-ink-2">
              <li>Study material is not treated as private. Answers from the cloud send the relevant text to Gemini through Firebase AI Logic.</li>
              <li>Your progress is saved on your device first, then synced to your account.</li>
              <li>Original files stay on the device you added them from.</li>
              <li>In a classroom workspace, its teachers can see progress.</li>
            </ul>
          </div>
        </Section>

        <Section id="faq" title="Before you start.">
          <div className={cn(card, "max-w-[760px] divide-y divide-line overflow-hidden")}>
            {FAQ.map((f) => (
              <Faq key={f.q} q={f.q} a={f.a} />
            ))}
          </div>
        </Section>

        <section aria-labelledby="start-h" className="border-t border-line">
          <div className={cn(wrap, "flex flex-col items-center gap-5 py-[clamp(64px,8vw,104px)] text-center")}>
            <h2 id="start-h" className="text-[clamp(30px,3.4vw,44px)] font-semibold leading-[1.1] tracking-[-0.03em]">
              Start with a syllabus.
            </h2>
            <p className="max-w-[480px] text-[15px] leading-6 text-ink-2">No account needed. Sign in any time to keep your work across devices.</p>
            <div className="flex flex-wrap justify-center gap-2.5">
              <Button onClick={asGuest} className={big}>
                Continue as guest
              </Button>
              <Button variant="outline" onClick={signIn} className={big}>
                Sign in
              </Button>
            </div>
          </div>
        </section>
      </main>

      <Toaster />
      <footer className="border-t border-line px-[clamp(16px,4vw,32px)] py-7 text-center text-small text-ink-2">Learning OS, built with Firebase AI Logic, Gemma 4 and Gemini</footer>
    </div>
  );
}

function Section({ id, title, ruled = false, children }: { id: string; title: string; /** A rule above, after the hero. */ ruled?: boolean; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className={cn(ruled && "border-t border-line")}>
      <div className={cn(wrap, "flex flex-col gap-7 py-[clamp(48px,6vw,72px)]")}>
        <h2 id={`${id}-h`} className="text-[28px] font-semibold leading-9 tracking-[-0.025em]">
          {title}
        </h2>
        {children}
      </div>
    </section>
  );
}

/** Collapsed until asked. No height animation (design-approved.md §6). */
function Faq({ q, a }: { q: string; a: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <h3>
        <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="flex min-h-[52px] w-full items-center justify-between gap-4 py-3 pl-5 pr-4 text-left text-body font-medium">
          {q}
          <ChevronDown aria-hidden="true" strokeWidth={1.75} className={cn("size-[18px] shrink-0 text-ink-2", open && "rotate-180")} />
        </button>
      </h3>
      {open && <p className="px-5 pb-4 text-small leading-5 text-ink-2">{a}</p>}
    </div>
  );
}
