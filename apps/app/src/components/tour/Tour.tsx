import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router";
import { useAuth } from "@/auth/AuthProvider";
import { cn } from "@/lib/utils";
import { TOUR_STEPS, placeCard, tourSeen, tourStore } from "./steps";

const CARD_W = 344;
const RING_PAD = 8;
/** Space between the ring and the card, as on the approved artboard. */
const CARD_GAP = 18;

type Rect = { top: number; left: number; width: number; height: number };

const visible = (el: Element | null | undefined): el is HTMLElement => {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
};

/** Sidebar steps: below 1100 px the sidebar is a closed drawer, so the step points at the button that opens it. */
const SIDEBAR = new Set(["library", "courses", "study"]);

/**
 * The element a step points at: its `data-tour` target when it is on screen; else, for a sidebar step, the menu button; else,
 * for Courses (before the sidebar has a Courses row), Home's Courses section. Null: the card is centred.
 */
export function tourTarget(name: string, root: ParentNode = document): HTMLElement | null {
  const direct = root.querySelector<HTMLElement>(`[data-tour="${name}"]`);
  if (visible(direct)) return direct;
  if (name === "courses") {
    const heading = [...root.querySelectorAll<HTMLElement>("main h2, main h3")].find((h) => h.textContent?.trim() === "Courses");
    const section = heading?.closest<HTMLElement>("section") ?? heading;
    if (visible(section)) return section;
  }
  if (SIDEBAR.has(name)) {
    const menu = root.querySelector<HTMLElement>('button[aria-label="Open menu"]');
    if (visible(menu)) return menu;
  }
  return null;
}

/** The visible box of a step's target, or null when nothing fits. */
function targetRect(name: string): Rect | null {
  const el = tourTarget(name);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { top: r.top, left: r.left, width: r.width, height: r.height };
}

/**
 * The onboarding tour (design-approved §6). Mounted once by the shell. It opens by itself once for a guest on Home (after
 * "Continue as guest"), and `startTour()` replays it. Each step dims the page, rings its target and shows a card under it;
 * Escape closes it, focus moves into the card and stays there.
 */
export function TourHost() {
  const open = useSyncExternalStore(tourStore.subscribe, tourStore.isOpen, () => false);
  const { pathname } = useLocation();
  const { status, isGuest } = useAuth();

  // Once, for a guest who has just arrived on Home.
  useEffect(() => {
    if (open || pathname !== "/" || status !== "ready" || !isGuest || tourSeen()) return;
    const id = window.setTimeout(() => tourStore.start(), 600);
    return () => window.clearTimeout(id);
  }, [open, pathname, status, isGuest]);

  if (!open) return null;
  return createPortal(<TourOverlay onClose={() => tourStore.close()} />, document.body);
}

export function TourOverlay({ onClose }: { onClose: () => void }) {
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const [cardH, setCardH] = useState(190);
  const card = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const textId = useId();
  const step = TOUR_STEPS[index]!;
  const last = index === TOUR_STEPS.length - 1;

  const measure = useCallback(() => setRect(targetRect(step.target)), [step.target]);

  useLayoutEffect(() => {
    tourTarget(step.target)?.scrollIntoView({ block: "nearest" });
    measure();
  }, [measure, step.target]);

  useEffect(() => {
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [measure]);

  useLayoutEffect(() => {
    if (card.current) setCardH(card.current.offsetHeight);
    card.current?.focus();
  }, [index]);

  // Focus returns to where it was when the tour closes.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    return () => before?.focus?.();
  }, []);

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    } else if (event.key === "Tab") {
      const items = [...(card.current?.querySelectorAll<HTMLElement>("button") ?? [])];
      if (items.length === 0) return;
      const first = items[0]!;
      const end = items[items.length - 1]!;
      if (event.shiftKey && (document.activeElement === first || document.activeElement === card.current)) {
        event.preventDefault();
        end.focus();
      } else if (!event.shiftKey && document.activeElement === end) {
        event.preventDefault();
        first.focus();
      }
    }
  }

  const view = { width: window.innerWidth, height: window.innerHeight };
  const ring = rect ? { top: rect.top - RING_PAD, left: rect.left - RING_PAD, width: rect.width + RING_PAD * 2, height: rect.height + RING_PAD * 2 } : null;
  const pos = placeCard(ring, view, { width: CARD_W, height: cardH }, CARD_GAP);
  // The small arrow on the card's edge that faces the target, over the target's centre where it can be.
  const arrow = ring
    ? {
        side: pos.top >= ring.top + ring.height ? ("top" as const) : pos.top + cardH <= ring.top ? ("bottom" as const) : null,
        left: Math.min(Math.max(ring.left + ring.width / 2 - pos.left - 6, 16), pos.width - 28),
      }
    : null;

  return (
    <div className="fixed inset-0 z-[60]" onKeyDown={onKeyDown}>
      {/* The dim: a full scrim with no target, else the ring's own shadow, which leaves the target lit. */}
      {ring ? (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed rounded-[16px]"
          style={{ ...ring, boxShadow: "0 0 0 2px #FFFFFF, 0 0 0 200vmax rgb(10 11 13 / 0.52)" }}
        />
      ) : (
        <div aria-hidden="true" className="fixed inset-0 bg-[rgb(10_11_13/0.52)]" />
      )}
      {/* Clicks outside the card do nothing: the tour ends with Skip, Escape or the last Next. */}
      <div aria-hidden="true" className="fixed inset-0" />
      <div
        ref={card}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={textId}
        tabIndex={-1}
        className="fixed flex flex-col gap-2 rounded-[12px] bg-surface px-[18px] pb-3.5 pt-[18px] text-ink shadow-[0_16px_40px_rgb(10_11_13/0.28)] outline-none"
        style={{ top: pos.top, left: pos.left, width: pos.width }}
      >
        {arrow?.side && <span aria-hidden="true" className={cn("absolute size-3 rotate-45 bg-surface", arrow.side === "top" ? "-top-1.5" : "-bottom-1.5")} style={{ left: arrow.left }} />}
        <p className="text-caption text-ink-2">
          {index + 1} of {TOUR_STEPS.length}
        </p>
        <h2 id={titleId} className="text-[16px] font-semibold leading-[22px]">
          {step.title}
        </h2>
        <p id={textId} className="text-[14px] leading-[21px] text-ink-2">
          {step.text}
        </p>
        <div className="mt-1.5 flex items-center gap-2">
          <div className="flex gap-[5px]" aria-hidden="true">
            {TOUR_STEPS.map((s, i) => (
              <span key={s.target} className={cn("h-1.5 rounded-[3px]", i === index ? "w-4 bg-ink" : "w-1.5 bg-ink-2/30")} />
            ))}
          </div>
          <div className="ml-auto flex items-center gap-1.5">
            <button type="button" onClick={onClose} className="h-[30px] rounded-[7px] px-2.5 text-small text-ink-2 hover:bg-surface-2 hover:text-ink">
              Skip
            </button>
            {index > 0 && (
              <button type="button" onClick={() => setIndex(index - 1)} className="h-[30px] rounded-[7px] px-2.5 text-small font-medium text-ink hover:bg-surface-2">
                Back
              </button>
            )}
            <button type="button" onClick={() => (last ? onClose() : setIndex(index + 1))} className="h-[30px] rounded-[7px] bg-ink px-3.5 text-small font-medium text-surface hover:bg-ink/90">
              {last ? "Done" : "Next"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
