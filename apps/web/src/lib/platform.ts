import { useSyncExternalStore } from "react";

/** Shell breakpoints from the screen specs: phone < 600, tablet 600–1024, desktop > 1024. */
export type Viewport = "phone" | "tablet" | "desktop";

const PHONE = "(max-width: 599.98px)";
const TABLET = "(max-width: 1024px)";

function subscribe(listener: () => void) {
  const queries = [matchMedia(PHONE), matchMedia(TABLET)];
  for (const query of queries) query.addEventListener("change", listener);
  return () => {
    for (const query of queries) query.removeEventListener("change", listener);
  };
}

function snapshot(): Viewport {
  return matchMedia(PHONE).matches ? "phone" : matchMedia(TABLET).matches ? "tablet" : "desktop";
}

export function useViewport(): Viewport {
  return useSyncExternalStore(subscribe, snapshot, () => "desktop");
}

/**
 * Whether this is a phone, as opposed to a narrow desktop window. Phones run the phone web app with no
 * on-device model, so the model card and chip are chosen by device, not by window width.
 */
export const isPhoneDevice: boolean = (() => {
  const nav = navigator as Navigator & { userAgentData?: { mobile?: boolean } };
  if (typeof nav.userAgentData?.mobile === "boolean") return nav.userAgentData.mobile;
  return /iPhone|iPod|Android.+Mobile/i.test(navigator.userAgent);
})();

/** Meta+K on macOS, Ctrl+K elsewhere. */
export const isApple = /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
export const modKeyLabel = isApple ? "⌘" : "Ctrl";
