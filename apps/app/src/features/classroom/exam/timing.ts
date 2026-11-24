/** When a test can start and when an attempt ends. All times are epoch milliseconds on the device's clock. */

export interface Window {
  opensAt: number;
  closesAt: number;
  durationMinutes: number;
}

export type Availability = "before" | "open" | "closed";

export function availability(w: Window, now: number): Availability {
  return now < w.opensAt ? "before" : now >= w.closesAt ? "closed" : "open";
}

/** The attempt ends after the duration, or when the window closes, whichever is first. */
export function endsAt(w: Window, startedAt: number): number {
  return Math.min(startedAt + w.durationMinutes * 60_000, w.closesAt);
}

export const remainingMs = (w: Window, startedAt: number, now: number): number => Math.max(0, endsAt(w, startedAt) - now);

/** "18:42" for the timer's face. */
export function clock(ms: number): string {
  const total = Math.ceil(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const two = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

/** "18 minutes 42 seconds left" for the timer's accessible name. */
export function clockName(ms: number): string {
  const total = Math.ceil(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m} ${m === 1 ? "minute" : "minutes"} ${s} ${s === 1 ? "second" : "seconds"} left`;
}

export const FIVE_MINUTES = 5 * 60_000;
