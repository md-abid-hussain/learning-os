import type { Pack } from "@learning-os/schema";
import { useState } from "react";
import { Markdown } from "@/components/content/Markdown";
import { Button } from "@/components/ui/button";

type Example = Pack["workedExamples"][number];

/**
 * A worked example whose steps open one at a time, so the learner tries each step before seeing it (a faded worked example:
 * the support goes away as they ask for less of it). The problem is always shown; "Show all" is there for a quick read.
 */
export function WorkedExample({ example }: { example: Example }) {
  const [shown, setShown] = useState(0);
  const total = example.steps.length;
  return (
    <article className="flex flex-col gap-3 rounded-card border border-line bg-surface p-5">
      <div className="text-body font-medium">
        <Markdown>{example.problem}</Markdown>
      </div>
      <ol className="flex flex-col gap-2.5">
        {/* Only the steps opened so far, and the next one as a prompt: the rest stay out of the list, not six lines of "hidden". */}
        {example.steps.slice(0, Math.min(shown + 1, total)).map((step, i) => (
          <li key={i} className="flex gap-3">
            <span aria-hidden="true" className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-surface-2 text-small font-medium">
              {i + 1}
            </span>
            {i < shown ? (
              <div className="min-w-0 flex-1">
                <Markdown>{step}</Markdown>
              </div>
            ) : (
              <span className="flex-1 text-ink-2">Try this step yourself, then open it.</span>
            )}
          </li>
        ))}
      </ol>
      {shown < total ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => setShown(shown + 1)}>
            Show step {shown + 1}
          </Button>
          <span className="text-small text-ink-2">of {total}</span>
          <Button size="sm" variant="ghost" onClick={() => setShown(total)}>
            Show all
          </Button>
        </div>
      ) : (
        <Button size="sm" variant="ghost" className="self-start" onClick={() => setShown(0)}>
          Hide steps and try again
        </Button>
      )}
    </article>
  );
}
