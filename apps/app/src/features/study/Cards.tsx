import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Markdown } from "@/components/content/Markdown";
import { Button } from "@/components/ui/button";
import { langAttrs } from "@/lib/language";
import { useTitle } from "@/lib/useTitle";
import { cn } from "@/lib/utils";
import { announce } from "@/kernel/live";
import { cardFace, intervalLabels, sessionCards, type SessionCard } from "./lib/cards";
import { practicePath } from "./lib/paths";
import { usePack } from "./PackLayout";

const RATINGS = [
  { rating: 1, key: "again", label: "Again" },
  { rating: 2, key: "hard", label: "Hard" },
  { rating: 3, key: "good", label: "Good" },
  { rating: 4, key: "easy", label: "Easy" },
] as const;

/**
 * Cards: spaced repetition on the pack's questions. The scheduler (FSRS, in the learner model) decides what is due and
 * when each card returns; the labels under the buttons are its own output. Every rating is written to the local log first,
 * so a closed tab loses nothing, and it works with no network.
 */
export function Component() {
  const { pack, base, state, record, removeCard } = usePack();
  useTitle(pack.title, usePack().courseTitle);
  const [params] = useSearchParams();
  const conceptId = params.get("concept") ?? undefined;
  const [mode, setMode] = useState<"due" | "anyway">("due");
  // The cards of a session are picked when it starts and kept, so rating one does not reshuffle the rest.
  const [deck, setDeck] = useState<SessionCard[] | null>(null);
  const [at, setAt] = useState(0);
  const [flipped, setFlipped] = useState(false);
  // "Remove card" asks twice: the first press arms it, the second takes the card away.
  const [armed, setArmed] = useState(false);
  const [ratings, setRatings] = useState<{ rating: number }[]>([]);
  const started = useRef(Date.now());
  const nowRef = useRef(Date.now());

  useEffect(() => {
    nowRef.current = Date.now();
    setDeck(sessionCards(pack, state, nowRef.current, mode, conceptId));
    setAt(0);
    setFlipped(false);
    setRatings([]);
    started.current = Date.now();
    // The deck is fixed at session start: later state changes (our own ratings) must not rebuild it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, conceptId, pack.id]);

  const current = deck?.[at];

  const rate = (rating: 1 | 2 | 3 | 4) => {
    if (!current) return;
    void record({ conceptId: current.card.conceptId, questionId: current.card.questionId, type: "card_reviewed", rating, durationMs: Date.now() - started.current });
    setRatings((r) => [...r, { rating }]);
    setAt((n) => n + 1);
    setFlipped(false);
    started.current = Date.now();
    announce(`${RATINGS[rating - 1]!.label}. ${at + 1} of ${deck!.length} done`);
  };

  const remove = async () => {
    if (!current) return;
    if (!armed) return setArmed(true);
    setArmed(false);
    await removeCard(current.card.questionId);
    // The card is gone from the deck: move on without counting it as a review.
    setAt((n) => n + 1);
    setFlipped(false);
    started.current = Date.now();
    announce("Card removed.");
  };

  useEffect(() => {
    setArmed(false);
  }, [at]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!current || e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = (e.target as HTMLElement).tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (!flipped && (e.key === " " || e.key === "Enter")) {
        if (tag === "BUTTON") return;
        e.preventDefault();
        setFlipped(true);
      } else if (flipped && ["1", "2", "3", "4"].includes(e.key)) rate(Number(e.key) as 1 | 2 | 3 | 4);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (deck === null) return null;

  if (!current) {
    const done = ratings.length;
    const later = Object.values(state.cards).filter((c) => c.due > nowRef.current).length;
    return (
      <div className="mx-auto flex w-full max-w-[720px] flex-col items-start gap-3">
        <h1 className="text-h1 font-semibold">{done > 0 ? "Session done" : mode === "due" ? "No cards due" : "No cards to review"}</h1>
        <p className="text-body text-ink-2">
          {done > 0 ? (
            <>
              You reviewed {done} {done === 1 ? "card" : "cards"}. {ratings.filter((r) => r.rating <= 2).length > 0 ? `${ratings.filter((r) => r.rating <= 2).length} came back as hard: they return sooner.` : "None felt hard."}
            </>
          ) : Object.keys(state.cards).length === 0 ? (
            "A card is made when you miss a question in Practice. It comes back here when it is due, so nothing is waiting yet."
          ) : (
            `Nothing is due right now. ${later} ${later === 1 ? "card is" : "cards are"} scheduled for later.`
          )}
        </p>
        <div className="flex flex-wrap gap-2">
          {mode === "due" && later > 0 && (
            <Button variant="outline" onClick={() => setMode("anyway")}>
              Review anyway
            </Button>
          )}
          {Object.keys(state.cards).length === 0 && done === 0 && (
            <Button asChild>
              <Link to={practicePath(base)}>Practise this unit</Link>
            </Button>
          )}
          <Button asChild variant={Object.keys(state.cards).length === 0 && done === 0 ? "outline" : "default"}>
            <Link to={base}>Back to the unit</Link>
          </Button>
        </div>
      </div>
    );
  }

  const face = cardFace(current.question);
  const intervals = intervalLabels(current.card, nowRef.current);
  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-4">
      <div className="flex flex-col gap-2.5">
        <h1 className="sr-only">Cards</h1>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-small text-ink-2">
          <span className="min-w-0">
            <span className="font-medium text-ink">{current.conceptTitle}</span>, card {at + 1} of {deck.length}
          </span>
          <span className="flex shrink-0 items-center gap-2 whitespace-nowrap">
            <span>{mode === "anyway" ? "Reviewing early" : "Due now"}</span>
            <button
              type="button"
              onClick={() => void remove()}
              aria-label={armed ? "Sure? Remove it" : "Remove card"}
              className={cn("h-7 rounded-[7px] px-2 text-caption font-medium hover:bg-surface-2", armed ? "text-danger" : "text-ink-2")}
            >
              {armed ? "Sure? Remove it" : "Remove"}
            </button>
          </span>
        </div>
        <span aria-hidden="true" className="block h-1 rounded-[2px] bg-surface-2">
          <span className="block h-1 rounded-[2px] bg-ink" style={{ width: `${(at / deck.length) * 100}%` }} />
        </span>
      </div>
      <section aria-label="Card" {...langAttrs(pack.language)} className="flex min-h-[300px] flex-col justify-center gap-[22px] rounded-[12px] border border-line bg-surface p-[clamp(24px,4vw,40px)]">
        <div className="font-reading text-[21px] leading-8">
          <Markdown>{face.front}</Markdown>
        </div>
        {current.question.type === "mcq" && current.question.options && (
          <ul className="flex flex-col gap-1.5 text-ink-2">
            {current.question.options.map((o) => (
              <li key={o} className="rounded-[8px] bg-surface-2 px-3 py-2 text-body">
                <Markdown inline>{o}</Markdown>
              </li>
            ))}
          </ul>
        )}
        {flipped && (
          <div className="flex flex-col gap-1.5 border-t border-line pt-5" aria-live="polite">
            <span className="text-caption font-semibold text-ink-2">Answer</span>
            <div className="font-reading text-reading">
              <Markdown>{face.back}</Markdown>
            </div>
          </div>
        )}
      </section>
      {!flipped ? (
        <Button onClick={() => setFlipped(true)} autoFocus className="self-start">
          Show answer <kbd className="hidden rounded border border-paper/30 px-1.5 font-mono text-caption [@media(hover:hover)_and_(min-width:640px)]:inline">Space</kbd>
        </Button>
      ) : (
        <div role="group" aria-label="How well did you know it" className="grid grid-cols-4 gap-2">
          {RATINGS.map(({ rating, key, label }) => (
            <Button
              key={rating}
              variant={rating === 3 ? "default" : "outline"}
              onClick={() => rate(rating)}
              aria-label={`${label}, back in ${intervals[key]}`}
              className="h-14 min-w-0 flex-col gap-0.5 px-2"
            >
              <span className="flex items-center gap-1.5 text-small">
                {label}
                <kbd aria-hidden="true" className="inline-flex h-4 min-w-4 items-center justify-center rounded-[4px] border border-current/30 px-1 font-sans text-[11px] font-medium">
                  {rating}
                </kbd>
              </span>
              <span className="max-w-full truncate text-caption font-normal opacity-80">{intervals[key]}</span>
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
