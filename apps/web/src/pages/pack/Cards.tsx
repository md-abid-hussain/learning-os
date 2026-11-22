import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { ArrowLeft, CircleCheck, Layers } from "lucide-react";
import { toast } from "sonner";
import { Markdown } from "@/components/Markdown";
import { PackBar } from "@/components/study/PackNav";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia } from "@/components/ui/empty";
import { Kbd } from "@/components/ui/kbd";
import { Progress } from "@/components/ui/progress";
import { announce } from "@/lib/live";
import { useViewport } from "@/lib/platform";
import { useTitle } from "@/lib/useTitle";
import { cn } from "@/lib/utils";
import { cardFace, formatInterval, intervalLabels, sessionCards, type SessionCard } from "@/study/cards";
import { Page } from "../Page";
import { usePack } from "./PackLayout";

const RATINGS = [
  { rating: 1, key: "again", label: "Again" },
  { rating: 2, key: "hard", label: "Hard" },
  { rating: 3, key: "good", label: "Good" },
  { rating: 4, key: "easy", label: "Easy" },
] as const;

const FOOTNOTE = "Cards work with no internet. A wrong answer in practice becomes a card automatically.";

/**
 * Cards (S3.7): spaced repetition over the flashcards that wrong answers made, scheduled by FSRS on this device. No Kernel call,
 * no network and no badge: every button writes a `card_reviewed` event, and the interval on each button is the scheduler's own
 * output for that card.
 */
export function Cards() {
  const { pack, state, workspaceId } = usePack();
  const [params] = useSearchParams();
  const conceptId = params.get("concept") ?? undefined;
  const [mode, setMode] = useState<"due" | "anyway">("due");
  useTitle(`Cards · ${pack.title}`);

  // The cards of a session are picked when it starts and kept, so rating one does not reshuffle the rest.
  const cards = useMemo(() => sessionCards(pack, state, Date.now(), mode, conceptId), [mode, conceptId, pack]); // eslint-disable-line react-hooks/exhaustive-deps

  if (cards.length === 0) {
    const nextDue = Object.values(state.cards).filter((c) => c.due > Date.now()).sort((a, b) => a.due - b.due)[0];
    return <NoneDue nextDue={nextDue?.due} anywayAvailable={mode === "due" && Boolean(nextDue)} onAnyway={() => setMode("anyway")} workspaceId={workspaceId} />;
  }
  return <Session key={`${mode}:${conceptId ?? ""}`} cards={cards} mode={mode} />;
}

function Header({ title, count }: { title: string; count: string }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-2">
      <h1 tabIndex={-1} className="font-display text-title-l font-semibold outline-none">
        {title}
      </h1>
      <p className="text-body tabular-nums text-muted-foreground">{count}</p>
    </header>
  );
}

function Nav() {
  const { pack, base } = usePack();
  const phone = useViewport() === "phone";
  return phone ? (
    <Link to={base} className="inline-flex min-h-11 items-center gap-1.5 text-body text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
      <ArrowLeft aria-hidden className="size-4" />
      {pack.title}
    </Link>
  ) : (
    <PackBar />
  );
}

function NoneDue({ nextDue, anywayAvailable, onAnyway }: { nextDue?: number; anywayAvailable: boolean; onAnyway(): void; workspaceId: string }) {
  return (
    <Page width="reader">
      <Nav />
      <Header title="Cards" count="0 due" />
      <Empty className="rounded-lg border bg-card">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Layers aria-hidden />
          </EmptyMedia>
          <h2 className="font-display text-title-s font-semibold">No cards due</h2>
          <EmptyDescription>
            A wrong answer in practice becomes a card automatically.
            {nextDue !== undefined && ` Next review in ${formatInterval(nextDue - Date.now())}.`}
          </EmptyDescription>
        </EmptyHeader>
        {anywayAvailable && (
          <EmptyContent>
            <Button variant="ghost" onClick={onAnyway} className="pointer-coarse:h-11">
              Review anyway
            </Button>
          </EmptyContent>
        )}
      </Empty>
      <p className="text-center text-caption text-muted-foreground">{FOOTNOTE}</p>
    </Page>
  );
}

function Session({ cards, mode }: { cards: SessionCard[]; mode: "due" | "anyway" }) {
  const { record, state, workspaceId } = usePack();
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [ratings, setRatings] = useState<{ conceptTitle: string; rating: number }[]>([]);
  const started = useRef(Date.now());
  const showRef = useRef<HTMLButtonElement>(null);
  const answerRef = useRef<HTMLDivElement>(null);
  const finished = index >= cards.length;
  const current = cards[index];

  // Turning a card focuses its answer, so it is read; rating moves focus to the next card's "Show answer".
  useEffect(() => {
    if (flipped) answerRef.current?.focus();
    else if (index > 0 && !finished) showRef.current?.focus();
  }, [flipped, index, finished]);

  const labels = useMemo(() => (current ? intervalLabels(current.card, Date.now()) : null), [current]);

  const rate = (rating: 1 | 2 | 3 | 4) => {
    if (!current || !labels) return;
    const key = RATINGS[rating - 1]!.key;
    void record({ conceptId: current.card.conceptId, questionId: current.card.questionId, type: "card_reviewed", rating, durationMs: Date.now() - started.current });
    const message = `Next review in ${labels[key]}`;
    toast(message);
    announce(message);
    setRatings((now) => [...now, { conceptTitle: current.conceptTitle, rating }]);
    setFlipped(false);
    setIndex((now) => now + 1);
    started.current = Date.now();
  };

  // Space and 1 to 4 act only while focus is inside the session (this wrapper), never in the dock or the status bar.
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey || finished) return;
    const target = event.target as HTMLElement;
    if (target.closest("input, textarea, [contenteditable]")) return;
    if (event.key === " " && !flipped && !target.closest("button")) {
      event.preventDefault();
      setFlipped(true);
    } else if (flipped && "1234".includes(event.key) && event.key.length === 1) {
      event.preventDefault();
      rate(Number(event.key) as 1 | 2 | 3 | 4);
    }
  };

  const countLabel = mode === "due" ? `${Math.min(index + 1, cards.length)} of ${cards.length} due` : `${Math.min(index + 1, cards.length)} of ${cards.length}`;

  return (
    <Page width="reader">
      <Nav />
      <Header title="Cards" count={finished ? `${cards.length} of ${cards.length}` : countLabel} />
      <Progress value={(index / cards.length) * 100} aria-label="Cards reviewed" />

      {finished ? (
        <Done ratings={ratings} workspaceId={workspaceId} nextCards={Object.values(state.cards)} />
      ) : (
        <div onKeyDown={onKeyDown} className="space-y-4">
          <FlashCard
            key={current!.card.questionId}
            card={current!}
            number={index + 1}
            total={cards.length}
            flipped={flipped}
            onFlip={() => setFlipped(true)}
            showRef={showRef}
            answerRef={answerRef}
          />
          {flipped && labels && (
            <div role="group" aria-label="How well did you know it?" className="grid grid-cols-2 gap-2 min-[560px]:grid-cols-4">
              {RATINGS.map(({ rating, key, label }) => (
                <Button key={rating} variant={rating === 3 ? "default" : "secondary"} onClick={() => rate(rating)} className="h-auto min-h-11 flex-col gap-0.5 py-2">
                  <span>{label}</span>
                  <span className="text-caption font-normal opacity-90">{labels[key]}</span>
                  <span className="text-caption font-normal opacity-90">
                    key <Kbd>{rating}</Kbd>
                  </span>
                </Button>
              ))}
            </div>
          )}
          <p className="text-center text-caption text-muted-foreground">{FOOTNOTE}</p>
        </div>
      )}
    </Page>
  );
}

interface FlashCardProps {
  card: SessionCard;
  number: number;
  total: number;
  flipped: boolean;
  onFlip(): void;
  showRef: React.RefObject<HTMLButtonElement | null>;
  answerRef: React.RefObject<HTMLDivElement | null>;
}

/**
 * One card. The front is a section named by its question; "Show answer" is a real button. Both sides stay in the page and
 * the hidden one is inert, so a screen reader only reaches the side that is showing. The turn is a fade under reduced motion.
 */
function FlashCard({ card, number, total, flipped, onFlip, showRef, answerRef }: FlashCardProps) {
  const { front, back } = cardFace(card.question);
  const titleId = `card-q-${card.question.id}`;
  const face = "col-start-1 row-start-1 flex min-h-[320px] min-w-0 flex-col gap-4 break-words rounded-lg border bg-card p-5 transition duration-[320ms] motion-reduce:transition-opacity max-[599px]:min-h-[420px]";
  return (
    <div className="grid min-w-0 overflow-hidden [perspective:1000px]">
      <section aria-labelledby={titleId} inert={flipped} aria-hidden={flipped} className={cn(face, "min-w-0 [backface-visibility:hidden]", flipped ? "pointer-events-none opacity-0 motion-safe:[transform:rotateY(90deg)]" : "opacity-100")}>
        <p className="text-caption font-medium uppercase tracking-wide text-muted-foreground">
          {card.conceptTitle} · Card {number} of {total}
        </p>
        <h2 id={titleId} className="font-display text-title-m font-semibold">
          <Markdown inline>{front}</Markdown>
        </h2>
        <p className="text-body text-muted-foreground">Show the answer with the button or Space</p>
        <div className="mt-auto">
          <Button ref={showRef} onClick={onFlip} size="lg" className="w-full pointer-coarse:h-11 min-[600px]:w-auto">
            Show answer
            <Kbd>Space</Kbd>
          </Button>
        </div>
      </section>
      <section
        aria-label="Answer"
        inert={!flipped}
        aria-hidden={!flipped}
        className={cn(face, "min-w-0 [backface-visibility:hidden]", !flipped ? "pointer-events-none opacity-0 motion-safe:[transform:rotateY(-90deg)]" : "opacity-100")}
      >
        <p className="text-caption font-medium uppercase tracking-wide text-muted-foreground">Answer</p>
        <div ref={answerRef} tabIndex={-1} className="font-serif text-reader outline-none">
          <Markdown>{back}</Markdown>
        </div>
      </section>
    </div>
  );
}

function Done({ ratings, workspaceId, nextCards }: { ratings: { conceptTitle: string; rating: number }[]; workspaceId: string; nextCards: { due: number }[] }) {
  const now = Date.now();
  const upcoming = nextCards.filter((c) => c.due > now).sort((a, b) => a.due - b.due);
  const first = upcoming[0];
  const sameBatch = first ? upcoming.filter((c) => c.due <= first.due + 12 * 3_600_000).length : 0;
  const hardest = [...ratings].filter((r) => r.rating <= 2).sort((a, b) => a.rating - b.rating)[0];
  const next = first ? `Next cards are due in ${formatInterval(first.due - now)} (${sameBatch}).` : "No more cards are scheduled yet.";
  return (
    <section aria-labelledby="cards-done" className="space-y-3 rounded-lg border bg-card p-6 text-center">
      <CircleCheck aria-hidden className="mx-auto size-8 text-success" />
      <h2 id="cards-done" className="font-display text-title-s font-semibold">
        {ratings.length} {ratings.length === 1 ? "card" : "cards"} reviewed
      </h2>
      <p className="text-body text-muted-foreground">
        {next}
        {hardest ? ` Hardest today: ${hardest.conceptTitle.toLowerCase()}.` : ""}
      </p>
      <Button asChild className="pointer-coarse:h-11">
        <Link to={`/w/${workspaceId}/today`}>Back to Today</Link>
      </Button>
    </section>
  );
}
