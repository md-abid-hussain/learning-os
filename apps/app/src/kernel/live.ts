import { useEffect, useRef } from "react";
import { toast } from "sonner";
let timer: ReturnType<typeof setTimeout> | undefined;

/**
 * Speak through the shell's one polite live region (`#sr-status`). Sync, model and queue changes go
 * here so a screen reader hears each change once. The text is cleared first so a repeat is announced again.
 */
export function announce(message: string) {
  let region = document.getElementById("sr-status");
  if (!region) {
    // Screens outside the shell (sign-in) have no #sr-status: make the one polite region here, hidden from sight only.
    region = document.createElement("div");
    region.id = "sr-status";
    region.setAttribute("role", "status");
    region.setAttribute("aria-live", "polite");
    region.className = "sr-only";
    document.body.append(region);
  }
  region.textContent = "";
  clearTimeout(timer);
  timer = setTimeout(() => {
    region.textContent = message;
  }, 50);
}

/**
 * A notice about the person's own work that they must be able to read: shown as a toast that stays long enough to read and can be
 * closed, and spoken by the toast's own polite region (so it is not also sent to `announce`). For what is lost or not sent, not for chatter.
 */
export function notify(message: string, options: { duration?: number; id?: string } = {}) {
  toast(message, { duration: options.duration ?? 15_000, ...(options.id ? { id: options.id } : {}) });
}

/** Take a notice back (the download toast, when the download stops). */
export function dismissNotice(id: string) {
  toast.dismiss(id);
}

/**
 * Speak a streamed answer once at each end instead of word by word: `start` when it begins, `done` when it ends.
 * Do not also put the streaming text in an `aria-live` region.
 */
export function useAnnounceStream(active: boolean, start: string, done = "The answer is ready.") {
  const was = useRef(false);
  useEffect(() => {
    if (active && !was.current) announce(start);
    else if (!active && was.current) announce(done);
    was.current = active;
  }, [active, start, done]);
}
