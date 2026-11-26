import { useEffect, useRef } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";

/** What a person sees when a screen throws or a screen's code fails to load (an update while the app was open, a lost connection). */
export function RouteError() {
  // Focus goes to the heading, so a screen reader reads what happened and the keyboard starts at the buttons below it.
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <div className="max-w-[720px] pt-6">
      <h1 ref={heading} tabIndex={-1} className="font-serif text-h2 outline-none">That screen didn't load</h1>
      <p className="mt-3 text-ink-2">Check your connection and try again. Your work on this device is safe.</p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Button onClick={() => window.location.reload()}>Reload</Button>
        <Button variant="outline" asChild>
          <Link to="/">Go to Home</Link>
        </Button>
      </div>
    </div>
  );
}
