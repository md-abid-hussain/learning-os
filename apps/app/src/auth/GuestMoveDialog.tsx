import { useRef, type KeyboardEvent } from "react";

/**
 * The question before a guest's work is moved into an account. It replaces the whole page, so nothing else can be reached
 * with the keyboard; the trap below keeps Tab on its two buttons all the same. Focus starts on No, the choice that loses nothing.
 * Escape does nothing: it is not a way to say Yes, and the question has to be answered either way.
 */
export function GuestMoveDialog({ onAnswer }: { onAnswer: (yes: boolean) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") return e.preventDefault();
    if (e.key !== "Tab") return;
    const buttons = [...(box.current?.querySelectorAll("button") ?? [])];
    const first = buttons[0];
    const last = buttons[buttons.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last?.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first?.focus();
    }
  };
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="guest-move-h" aria-describedby="guest-move-d" onKeyDown={onKeyDown} className="grid min-h-dvh place-items-center bg-paper p-6 text-ink">
      <div ref={box} className="flex max-w-[440px] flex-col gap-3">
        <h1 id="guest-move-h" className="font-serif text-h3">Bring this device&apos;s guest work into your account?</h1>
        <p id="guest-move-d" className="text-body text-ink-2">Courses, sources and progress made here as a guest. If you say no, they stay on this device, apart from your account.</p>
        <div className="flex gap-3">
          <button type="button" onClick={() => onAnswer(true)} className="h-10 rounded-full bg-ink px-5 text-small font-medium text-paper">
            Yes
          </button>
          <button type="button" autoFocus onClick={() => onAnswer(false)} className="h-10 rounded-full border border-line px-5 text-small font-medium">
            No
          </button>
        </div>
      </div>
    </div>
  );
}
