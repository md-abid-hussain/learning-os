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
        {example.steps.map((step, i) => (
          <li key={i} className="flex gap-3">
            <span aria-hidden="true" className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-surface-2 font-mono text-mono">
              {i + 1}
            </span>
            {i < shown ? (
              <div className="min-w-0 flex-1">
                <Markdown>{step}</Markdown>
              </div>
            ) : (
              <span className="flex-1 text-ink-2">{i === shown ? "Try this step yourself, then open it." : "Hidden until you open the step before."}</span>
            )}
          </li>
        ))}
      </ol>
      {shown < total ? (
        <div className="flex gap-2">
          <Button size="sm" onClick={() => setShown(shown + 1)}>
            Show step {shown + 1}
          </Button>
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
