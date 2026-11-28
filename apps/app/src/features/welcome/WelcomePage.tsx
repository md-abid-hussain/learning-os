import { BookOpen, Camera, ChevronDown, Cloud, GraduationCap, Headphones, Laptop, Library, MessageCircleQuestion, Mic, NotebookPen, Search, ShieldCheck, type LucideIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/toaster";
import { ProductMark, Wordmark } from "@/shell/ProductMark";
import { useTheme } from "@/lib/theme";
import { useTitle } from "@/lib/useTitle";
import { cn } from "@/lib/utils";
import { FAQ, FEATURES, PILLARS, STEPS } from "./content";
import { markEntered } from "./entered";
import { DeviceCheck } from "./DeviceCheck";

const wrap = "mx-auto w-full max-w-[1360px] px-[clamp(20px,4vw,56px)]";
const card = "rounded-[12px] border border-line bg-surface";
const big = "h-11 px-5 text-body";
const featureIcons: Record<(typeof FEATURES)[number]["title"], LucideIcon> = {
  "Ask anything": Search,
  "Snap & Solve": Camera,
  Listen: Headphones,
  "Teach it back": MessageCircleQuestion,
  Library: Library,
  Notes: NotebookPen,
  Classroom: GraduationCap,
  "Talk instead of type": Mic,
};
const pillarIcons: LucideIcon[] = [BookOpen, GraduationCap, Laptop];

/** Pixel sizes of the screenshots in public/landing (captured at 2x from the real app). */
const SIZES = { app: [2560, 1600], panel: [2048, 1568], route: [1168, 880] } as const;

/** A screenshot of the real app in the current theme, framed like a window. Only the matching theme's file loads. */
function Shot({ name, alt, size = "panel", priority = false, className }: { name: string; alt: string; size?: keyof typeof SIZES; priority?: boolean; className?: string }) {
  const { theme } = useTheme();
  const [w, h] = SIZES[size];
  return (
    <div className={cn("overflow-hidden rounded-[12px] border border-line bg-surface shadow-[0_24px_64px_-24px_rgb(16_17_20/0.25),0_1px_3px_rgb(16_17_20/0.06)] dark:shadow-[0_24px_64px_-24px_rgb(0_0_0/0.7)]", className)}>
      <img
        src={`/landing/${name}-${theme}.webp`}
        alt={alt}
        width={w}
        height={h}
        loading={priority ? "eager" : "lazy"}
        decoding="async"
        {...(priority ? { fetchPriority: "high" as const } : {})}
        className="block h-auto w-full"
      />
    </div>
  );
}

/**
 * The front door (outside the shell): what Learning OS is, shown with the real app. Wide on a laptop, one column on a
 * tablet. Choosing guest or sign in records `los.entered` so `/` opens Home from then on. Product statements come from
 * content.ts or are tracked claims.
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
      <header className="sticky top-0 z-30 border-b border-line bg-paper/90 backdrop-blur-sm">
        <div className={cn(wrap, "flex h-16 items-center gap-6")}>
          <Link to="/welcome" className="flex h-9 shrink-0 items-center gap-2.5" aria-label="Learning OS">
            <ProductMark />
            <Wordmark />
          </Link>
          <nav aria-label="On this page" className="hidden flex-1 items-center gap-1 min-[900px]:flex">
            {[
              ["#how", "How it works"],
              ["#hybrid", "Device and cloud"],
              ["#features", "Features"],
              ["#faq", "Questions"],
            ].map(([href, label]) => (
              <a key={href} href={href} className="rounded-[8px] px-3 py-1.5 text-small font-medium text-ink-2 hover:bg-surface-2 hover:text-ink">
                {label}
              </a>
            ))}
          </nav>
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <Button variant="ghost" onClick={signIn} className="text-ink-2">
              Sign in
            </Button>
            <Button onClick={asGuest}>Continue as guest</Button>
          </div>
        </div>
      </header>

      <main id="welcome-main" tabIndex={-1} className="outline-none">
        <section aria-labelledby="hero-h">
          <div className={cn(wrap, "flex flex-col gap-12 pb-[clamp(56px,7vw,96px)] pt-[clamp(48px,7vw,96px)]")}>
            <div className="grid items-end gap-x-16 gap-y-8 min-[1024px]:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
              <div className="flex flex-col gap-6">
                <span className="inline-flex h-7 w-fit items-center gap-2 whitespace-nowrap rounded-[8px] border border-line bg-surface px-2.5 text-small text-ink-2">
                  <span aria-hidden="true" className="size-1.5 rounded-full bg-device" /> Gemma 4 on your device, Gemini in the cloud
                </span>
                <h1 id="hero-h" className="text-balance text-[clamp(40px,5.4vw,72px)] font-semibold leading-[1.04] tracking-[-0.04em]">
                  Turn what you need to learn into a full course.
                </h1>
              </div>
              <div className="flex flex-col gap-6">
                <p className="text-pretty text-[17px] leading-[28px] text-ink-2">
                  Paste a syllabus, drop in your notes, add a link or just name a goal. Learning OS plans the units, writes the lessons and builds practice, flashcards and audio from your own material. The tutor answers on your device when it can, and in the cloud when it can't.
                </p>
                <div className="flex flex-wrap items-center gap-2.5">
                  <Button onClick={asGuest} className={big}>
                    Continue as guest
                  </Button>
                  <Button variant="outline" onClick={signIn} className={big}>
                    Sign in
                  </Button>
                  <span className="text-small text-ink-2">No account needed.</span>
                </div>
              </div>
            </div>
            <Shot name="app" size="app" priority alt="Learning OS with a lesson open: the sidebar, a lesson on variables and algebraic expressions, and a labelled diagram." />
          </div>
        </section>

        <section aria-label="What Learning OS does" className="border-y border-line bg-surface">
          <ul className={cn(wrap, "grid grid-cols-[repeat(auto-fit,minmax(min(260px,100%),1fr))] gap-x-10 gap-y-8 py-12")}>
            {PILLARS.map((p, i) => {
              const Icon = pillarIcons[i]!;
              return (
                <li key={p.title} className="flex gap-4">
                  <span className="grid size-9 shrink-0 place-items-center rounded-[8px] border border-line text-ink">
                    <Icon aria-hidden="true" className="size-[18px]" strokeWidth={1.75} />
                  </span>
                  <span className="flex flex-col gap-1">
                    <span className="text-[15px] font-semibold leading-5">{p.title}</span>
                    <span className="text-small leading-5 text-ink-2">{p.body}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </section>

        <Section id="how" title="From a goal to a course you can study" lead="Four steps, and the first unit is ready to read while the rest build.">
          <ol className="flex flex-col gap-[clamp(48px,7vw,96px)]">
            {STEPS.map((s, i) => (
              <li
                key={s.title}
                className={cn(
                  "grid items-center gap-x-16 gap-y-8",
                  // The screenshot always gets the wide column, on whichever side it sits.
                  i % 2 === 0 ? "min-[1024px]:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]" : "min-[1024px]:grid-cols-[minmax(0,8fr)_minmax(0,4fr)]",
                )}
              >
                <div className={cn("flex max-w-[520px] flex-col gap-3", i % 2 === 1 && "min-[1024px]:order-2")}>
                  <span className="text-small font-medium text-ink-2">Step {i + 1}</span>
                  <h3 className="text-[clamp(22px,2.2vw,28px)] font-semibold leading-tight tracking-[-0.02em]">{s.title}</h3>
                  <p className="text-[16px] leading-[26px] text-ink-2">{s.body}</p>
                </div>
                <Shot name={s.shot} alt={s.alt} />
              </li>
            ))}
          </ol>
        </Section>

        <Section id="hybrid" title="Two models, one tutor" lead="Every AI call goes through one Kernel built on Firebase AI Logic, and the route chip tells you where each answer ran." tinted>
          <div className="grid items-start gap-x-16 gap-y-10 min-[1024px]:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]">
            <div className="flex flex-col gap-4">
              <article className={cn(card, "flex gap-4 p-5")}>
                <span className="grid size-9 shrink-0 place-items-center rounded-[8px] bg-device-soft text-device">
                  <Laptop aria-hidden="true" className="size-[18px]" strokeWidth={1.75} />
                </span>
                <div className="flex flex-col gap-1.5">
                  <h3 className="text-h3 font-semibold">On your device</h3>
                  <p className="text-small leading-5 text-ink-2">
                    Chrome's built-in Gemma 4 tutors for free and offline on capable devices: desktop Chrome 158 or later with the Gemma 4 flag, and about 3 GB of GPU memory recommended. On-device answers are in English.
                  </p>
                </div>
              </article>
              <article className={cn(card, "flex gap-4 p-5")}>
                <span className="grid size-9 shrink-0 place-items-center rounded-[8px] bg-cloud-soft text-cloud">
                  <Cloud aria-hidden="true" className="size-[18px]" strokeWidth={1.75} />
                </span>
                <div className="flex flex-col gap-1.5">
                  <h3 className="text-h3 font-semibold">In the cloud</h3>
                  <p className="text-small leading-5 text-ink-2">Gemini builds your course once, and answers when your device can't, or when you ask in another language. Other devices use the cloud automatically.</p>
                </div>
              </article>
              <DeviceCheck className={cn(card, "p-5")} />
            </div>
            <figure className="m-0 flex flex-col gap-3">
              <Shot name="route" size="route" alt="The Where answers run panel: this device, the cloud, and the choice of Auto, Device first or Cloud first." />
              <figcaption className="text-small text-ink-2">Click the pill in the top bar to see both sides and choose where answers should run.</figcaption>
            </figure>
          </div>
        </Section>

        <Section id="features" title="Everything for studying, in one place">
          <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(250px,100%),1fr))] gap-4">
            {FEATURES.map((f) => {
              const Icon = featureIcons[f.title];
              return (
                <li key={f.title} className={cn(card, "flex flex-col gap-2.5 p-5")}>
                  <Icon aria-hidden="true" className="size-[18px] text-ink-2" strokeWidth={1.75} />
                  <h3 className="text-body font-semibold">{f.title}</h3>
                  <p className="text-small leading-5 text-ink-2">{f.body}</p>
                </li>
              );
            })}
          </ul>
        </Section>

        <Section id="privacy" title="Plain about what happens to your work" tinted>
          <div className={cn(card, "flex flex-wrap items-start gap-x-6 gap-y-4 p-6")}>
            <span className="grid size-9 shrink-0 place-items-center rounded-[8px] bg-surface-2 text-ink-2">
              <ShieldCheck aria-hidden="true" className="size-[18px]" strokeWidth={1.75} />
            </span>
            <ul className="grid min-w-0 flex-[1_1_320px] list-disc gap-x-12 gap-y-2 pl-[18px] text-body leading-[22px] text-ink-2 min-[1024px]:grid-cols-2">
              <li>Study material is not treated as private. Answers from the cloud send the relevant text to Gemini through Firebase AI Logic.</li>
              <li>Your progress is saved on your device first, then synced to your account.</li>
              <li>Original files stay on the device you added them from.</li>
              <li>In a classroom workspace, its teachers can see progress.</li>
            </ul>
          </div>
        </Section>

        <section id="faq" aria-labelledby="faq-h">
          <div className={cn(wrap, "grid gap-x-16 gap-y-8 py-[clamp(56px,7vw,96px)] min-[1024px]:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]")}>
            <div className="flex flex-col gap-3">
              <h2 id="faq-h" className="text-[clamp(28px,3vw,40px)] font-semibold leading-tight tracking-[-0.03em]">
                Before you start
              </h2>
              <p className="text-body text-ink-2">The short answers. Everything else is one click away inside the app.</p>
            </div>
            <div className={cn(card, "divide-y divide-line overflow-hidden")}>
              {FAQ.map((f) => (
                <Faq key={f.q} q={f.q} a={f.a} />
              ))}
            </div>
          </div>
        </section>

        <section aria-labelledby="start-h" className="border-t border-line bg-surface">
          <div className={cn(wrap, "flex flex-wrap items-center justify-between gap-x-10 gap-y-6 py-[clamp(48px,6vw,80px)]")}>
            <div className="flex max-w-[640px] flex-col gap-2">
              <h2 id="start-h" className="text-[clamp(28px,3vw,40px)] font-semibold leading-tight tracking-[-0.03em]">
                Start with a syllabus.
              </h2>
              <p className="text-[16px] leading-[26px] text-ink-2">No account needed. Sign in any time to keep your work across devices.</p>
            </div>
            <div className="flex flex-wrap gap-2.5">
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
      <footer className="border-t border-line">
        <div className={cn(wrap, "flex flex-wrap items-center justify-between gap-4 py-7 text-small text-ink-2")}>
          <span className="flex items-center gap-2.5">
            <ProductMark />
            <span>Learning OS</span>
          </span>
          <span>Built with Firebase AI Logic, Gemma 4 and Gemini</span>
        </div>
      </footer>
    </div>
  );
}

function Section({ id, title, lead, tinted = false, children }: { id: string; title: string; lead?: string; /** The surface colour, to set a section apart. */ tinted?: boolean; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className={cn("scroll-mt-16", tinted && "border-y border-line bg-surface")}>
      <div className={cn(wrap, "flex flex-col gap-10 py-[clamp(56px,7vw,96px)]")}>
        <div className="flex max-w-[760px] flex-col gap-3">
          <h2 id={`${id}-h`} className="text-[clamp(28px,3vw,40px)] font-semibold leading-tight tracking-[-0.03em]">
            {title}
          </h2>
          {lead && <p className="text-[17px] leading-[28px] text-ink-2">{lead}</p>}
        </div>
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
        <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="flex min-h-14 w-full items-center justify-between gap-4 py-3 pl-5 pr-4 text-left text-body font-medium hover:bg-surface-2/60">
          {q}
          <ChevronDown aria-hidden="true" strokeWidth={1.75} className={cn("size-[18px] shrink-0 text-ink-2", open && "rotate-180")} />
        </button>
      </h3>
      {open && <p className="px-5 pb-4 text-small leading-5 text-ink-2">{a}</p>}
    </div>
  );
}
