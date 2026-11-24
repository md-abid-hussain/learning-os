import { ArrowUp, Mic } from "lucide-react";
import { useEffect, useState } from "react";
import { useMotion } from "@/lib/motion";

const PHRASES = ["Paste your syllabus", "Organic Chemistry II, exam on 12 March", "Teach me linear algebra from my notes", "Quiz me on chapter 4"];

/**
 * A picture of the real omnibar: a field that types its own suggestions, with the mic beside send. It is not an input; the
 * visitor starts for real once they are inside. Reduced and off: the first phrase, still.
 */
export function HeroOmnibar() {
  const { full } = useMotion();
  const [text, setText] = useState(full ? "" : PHRASES[0]!);
  useEffect(() => {
    if (!full) {
      setText(PHRASES[0]!);
      return;
    }
    let p = 0;
    let c = 0;
    let dir = 1;
    const id = setInterval(() => {
      const phrase = PHRASES[p]!;
      c += dir;
      if (dir === 1 && c >= phrase.length + 14) dir = -1; // hold the finished phrase for a beat
      if (dir === -1 && c <= 0) {
        dir = 1;
        p = (p + 1) % PHRASES.length;
      }
      setText(phrase.slice(0, Math.min(c, phrase.length)));
    }, 55);
    return () => clearInterval(id);
  }, [full]);
  return (
    <div aria-hidden="true" className="flex h-14 items-center gap-3 rounded-full border border-line bg-surface pl-5 pr-2 shadow-[var(--shadow-2)]">
      <span className="min-w-0 flex-1 truncate text-left text-body text-ink">
        {text}
        {full && <span className="ml-px inline-block h-5 w-px translate-y-1 animate-pulse bg-ink" />}
      </span>
      <span className="grid size-10 place-items-center rounded-full text-ink-2">
        <Mic className="size-5" />
      </span>
      <span className="grid size-10 place-items-center rounded-full bg-ink text-paper">
        <ArrowUp className="size-5" />
      </span>
    </div>
  );
}
