import { useEffect } from "react";

/**
 * The omnibar is built by P2 (features/omnibar). The shell only needs a way to open it: from the top bar, the phone bar's
 * centre button, and the ⌘K or "/" shortcut. P2 subscribes with `useOmnibarRequest`; until then the request is ignored.
 */
const EVENT = "los:omnibar";

export interface OmnibarRequest {
  /** Start with the microphone ready (the phone bar's centre button). */
  voice?: boolean;
  /** Run this text as soon as the omnibar opens (a suggestion the learner tapped). */
  text?: string;
}

export function openOmnibar(request: OmnibarRequest = {}): void {
  window.dispatchEvent(new CustomEvent<OmnibarRequest>(EVENT, { detail: request }));
}

export function useOmnibarRequest(handler: (request: OmnibarRequest) => void): void {
  useEffect(() => {
    const listener = (e: Event) => handler((e as CustomEvent<OmnibarRequest>).detail ?? {});
    window.addEventListener(EVENT, listener);
    return () => window.removeEventListener(EVENT, listener);
  }, [handler]);
}

/** True when the key press should open the omnibar: ⌘K or Ctrl+K anywhere, or "/" when no text field has focus. */
export function isOmnibarShortcut(e: KeyboardEvent): boolean {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") return true;
  if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return false;
  const el = e.target as HTMLElement | null;
  const tag = el?.tagName;
  return !(tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el?.isContentEditable);
}
