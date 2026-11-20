let timer: ReturnType<typeof setTimeout> | undefined;

/**
 * Speak through the shell's one polite live region (`#sr-status`). Sync, model and queue changes go
 * here so a screen reader hears each change once. The text is cleared first so a repeat is announced again.
 */
export function announce(message: string) {
  const region = document.getElementById("sr-status");
  if (!region) return;
  region.textContent = "";
  clearTimeout(timer);
  timer = setTimeout(() => {
    region.textContent = message;
  }, 50);
}
