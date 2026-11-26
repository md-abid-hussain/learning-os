/**
 * Arrow keys inside `role="radiogroup"` and `role="tablist"` (the ARIA patterns; a tab is selected as it is reached): Right/Down selects the next enabled radio, Left/Up the previous,
 * Home and End the first and last, wrapping at the ends. The radios here are buttons, so selecting is a click and
 * the radio that was just chosen takes focus. One listener serves every group in the app.
 */
export function radioKeyTarget(radios: readonly HTMLElement[], from: HTMLElement, key: string): HTMLElement | null {
  const enabled = radios.filter((r) => !(r as HTMLButtonElement).disabled && r.getAttribute("aria-disabled") !== "true");
  const at = enabled.indexOf(from);
  if (at < 0 || enabled.length < 2) return null;
  if (key === "ArrowRight" || key === "ArrowDown") return enabled[(at + 1) % enabled.length]!;
  if (key === "ArrowLeft" || key === "ArrowUp") return enabled[(at - 1 + enabled.length) % enabled.length]!;
  if (key === "Home") return enabled[0]!;
  if (key === "End") return enabled[enabled.length - 1]!;
  return null;
}

export function handleRadioKeys(e: KeyboardEvent) {
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  const el = e.target instanceof HTMLElement ? e.target : null;
  const role = el?.getAttribute("role");
  if (!el || (role !== "radio" && role !== "tab")) return;
  const group = el.closest(role === "radio" ? '[role="radiogroup"]' : '[role="tablist"]');
  if (!group) return;
  const next = radioKeyTarget([...group.querySelectorAll<HTMLElement>(`[role="${role}"]`)], el, e.key);
  if (!next) return;
  e.preventDefault();
  next.focus();
  next.click();
}

export function installRadioKeys(): () => void {
  document.addEventListener("keydown", handleRadioKeys);
  return () => document.removeEventListener("keydown", handleRadioKeys);
}
