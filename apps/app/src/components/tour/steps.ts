/** The five steps of the onboarding tour (docs/redesign/design-approved.md §6). Targets are `data-tour` attributes on the shell and Home. */
export interface TourStep {
  target: string;
  title: string;
  text: string;
}

export const TOUR_STEPS: readonly TourStep[] = [
  { target: "ask", title: "Ask anything", text: "A question, a link, a file or a goal. The agent works out what to do and shows each step." },
  { target: "library", title: "Your library", text: "Everything you add lands here, searchable and cited. Ask across all of it." },
  { target: "courses", title: "Courses", text: "Say what you want to learn and pick the topics. Units build while you study." },
  { target: "study", title: "Study", text: "Today's plan, practice and cards, from what you have learned so far." },
  { target: "route", title: "Where answers run", text: "Teal is this device: free and offline. Indigo is the cloud. Click it for details." },
];

/** Shown once per browser; "Tour" in the sidebar replays it. */
export const TOUR_SEEN_KEY = "learningOs.tour.seen.v1";

type Listener = () => void;
let open = false;
const listeners = new Set<Listener>();
const emit = () => listeners.forEach((l) => l());

export const tourStore = {
  isOpen: () => open,
  subscribe(listener: Listener) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  start() {
    open = true;
    emit();
  },
  close() {
    open = false;
    try {
      localStorage.setItem(TOUR_SEEN_KEY, "1");
    } catch {
      /* private mode: it may show again next time */
    }
    emit();
  },
};

/** Replay the tour (the sidebar's Tour row). */
export const startTour = () => tourStore.start();

export function tourSeen(): boolean {
  try {
    return localStorage.getItem(TOUR_SEEN_KEY) === "1";
  } catch {
    return true;
  }
}

/** Where the card goes: under the target when it fits, else above, else centred; always inside the viewport. */
export function placeCard(target: { top: number; left: number; width: number; height: number } | null, view: { width: number; height: number }, card: { width: number; height: number }, gap = 12, margin = 12, inset = 8) {
  const width = Math.min(card.width, view.width - margin * 2);
  if (!target) return { top: Math.max(margin, (view.height - card.height) / 2), left: Math.max(margin, (view.width - width) / 2), width };
  const below = target.top + target.height + gap;
  const above = target.top - gap - card.height;
  const top = below + card.height <= view.height - margin ? below : above >= margin ? above : Math.max(margin, view.height - margin - card.height);
  // A little in from the ring's left edge, as on the artboard.
  const left = Math.min(Math.max(margin, target.left + inset), view.width - margin - width);
  return { top, left, width };
}
