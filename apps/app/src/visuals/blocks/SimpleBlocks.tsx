import katex from "katex";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { CalloutB, CardsB, MathB, QuizB, StepsB, TableB, TimelineB } from "./types";

/** KaTeX as MathML with `trust` off: macros that fetch or define things do nothing, and a screen reader can read it. */
export function renderTex(tex: string, display: boolean): string {
  return katex.renderToString(tex, { displayMode: display, output: "mathml", throwOnError: false, strict: "ignore", trust: false, maxSize: 10, maxExpand: 1000 });
}

export function MathView({ block }: { block: Pick<MathB, "tex" | "display"> & { caption?: string } }) {
  const html = useMemo(() => renderTex(block.tex, block.display), [block.tex, block.display]);
  return (
    <figure className="flex flex-col items-center gap-2 overflow-x-auto py-2">
      {/* KaTeX output with trust off: MathML elements only. */}
      <div className="text-[1.15em]" dangerouslySetInnerHTML={{ __html: html }} />
      {block.caption && <figcaption className="text-small text-ink-2">{block.caption}</figcaption>}
    </figure>
  );
}

export function TableView({ block }: { block: TableB }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[420px] border-collapse text-left text-small">
        <thead>
          <tr>
            {block.columns.map((c) => (
              <th key={c} scope="col" className="border-b-2 border-line bg-surface-2 px-3 py-2 font-semibold">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {block.rows.map((r, i) => (
            <tr key={i}>
              {r.map((cell, j) => (
                <td key={j} className="border-b border-line px-3 py-2 align-top">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Steps open one at a time, so the learner tries each before seeing it (a faded worked example). */
export function StepsView({ block }: { block: StepsB }) {
  const [shown, setShown] = useState(1);
  return (
    <div className="flex flex-col gap-3">
      <ol className="flex flex-col gap-3">
        {block.steps.map((s, i) => (
          <li key={i} className={cn("flex gap-3 transition-opacity", i >= shown && "opacity-40")}>
            <span aria-hidden="true" className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-surface-2 font-mono text-mono">
              {i + 1}
            </span>
            {i < shown ? (
              <div className="min-w-0 flex-1">
                <p>{s.text}</p>
                {s.math && <MathView block={{ tex: s.math, display: true }} />}
                {s.why && <p className="text-small text-ink-2">Why: {s.why}</p>}
              </div>
            ) : (
              <span className="text-ink-2">Try this step yourself, then open it.</span>
            )}
          </li>
        ))}
      </ol>
      {shown < block.steps.length ? (
        <div className="flex gap-2">
          <Button size="sm" onClick={() => setShown(shown + 1)}>
            Show step {shown + 1}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setShown(block.steps.length)}>
            Show all
          </Button>
        </div>
      ) : (
        shown > 1 && (
          <Button size="sm" variant="ghost" className="self-start" onClick={() => setShown(1)}>
            Hide steps and try again
          </Button>
        )
      )}
    </div>
  );
}

export function CardsView({ block, onSave }: { block: CardsB; onSave?: (cards: CardsB["cards"]) => void }) {
  const [flipped, setFlipped] = useState<ReadonlySet<number>>(new Set());
  const toggle = (i: number) =>
    setFlipped((s) => {
      const n = new Set(s);
      if (n.has(i)) n.delete(i);
      else n.add(i);
      return n;
    });
  return (
    <div className="flex flex-col gap-3">
      <ul className="grid gap-3 sm:grid-cols-2">
        {block.cards.map((c, i) => {
          const on = flipped.has(i);
          return (
            <li key={i}>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => toggle(i)}
                className="flex min-h-24 w-full flex-col justify-center gap-1 rounded-card border border-line bg-surface p-4 text-left transition-colors hover:bg-surface-2"
              >
                <span className="text-caption uppercase tracking-wide text-ink-2">{on ? "Answer" : "Question"}</span>
                <span className="text-body">{on ? c.back : c.front}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {onSave && (
        <Button size="sm" variant="outline" className="self-start" onClick={() => onSave(block.cards)}>
          Save these cards
        </Button>
      )}
    </div>
  );
}

export function QuizView({ block }: { block: QuizB }) {
  const [picked, setPicked] = useState<Record<number, number>>({});
  const score = Object.entries(picked).filter(([q, a]) => block.questions[Number(q)]!.answer === a).length;
  return (
    <div className="flex flex-col gap-5">
      {block.questions.map((q, qi) => {
        const choice = picked[qi];
        const done = choice !== undefined;
        return (
          <fieldset key={qi} className="flex flex-col gap-2">
            <legend className="mb-1 text-body font-medium">{q.stem}</legend>
            {q.choices.map((c, ci) => (
              <button
                key={ci}
                type="button"
                disabled={done}
                onClick={() => setPicked((p) => ({ ...p, [qi]: ci }))}
                className={cn(
                  "flex items-center justify-between gap-3 rounded-control border px-3.5 py-2.5 text-left text-small transition-colors disabled:cursor-default",
                  !done && "border-line hover:bg-surface-2",
                  done && ci === q.answer && "border-success bg-surface-2",
                  done && choice === ci && ci !== q.answer && "border-danger",
                  done && ci !== q.answer && choice !== ci && "border-line opacity-70",
                )}
              >
                <span>{c}</span>
                {done && ci === q.answer && <span className="text-success">Right</span>}
                {done && choice === ci && ci !== q.answer && <span className="text-danger">Yours</span>}
              </button>
            ))}
            {done && q.explanation && <p className="rounded-control bg-surface-2 p-3 text-small">{q.explanation}</p>}
          </fieldset>
        );
      })}
      {Object.keys(picked).length === block.questions.length && (
        <p className="text-body font-medium" aria-live="polite">
          {score} of {block.questions.length} right.
        </p>
      )}
    </div>
  );
}

const CALLOUT = { key: "border-ink bg-surface-2", warning: "border-warn bg-surface-2", tip: "border-device bg-device-soft" } as const;
const CALLOUT_LABEL = { key: "Key point", warning: "Careful", tip: "Tip" } as const;

export function CalloutView({ block }: { block: CalloutB }) {
  return (
    <aside className={cn("rounded-control border-l-4 p-4", CALLOUT[block.tone])}>
      <div className="mb-1 text-caption font-semibold uppercase tracking-wide text-ink-2">{CALLOUT_LABEL[block.tone]}</div>
      <p className="text-body">{block.text}</p>
    </aside>
  );
}

export function TimelineView({ block }: { block: TimelineB }) {
  return (
    <ol className="relative flex flex-col gap-5 border-l-2 border-line pl-6">
      {block.events.map((e, i) => (
        <li key={i} className="relative">
          <span aria-hidden="true" className="absolute -left-[31px] top-1.5 size-3 rounded-full border-2 border-ink bg-paper" />
          <div className="font-mono text-mono text-ink-2">{e.when}</div>
          <div className="text-body font-medium">{e.label}</div>
          {e.detail && <p className="text-small text-ink-2">{e.detail}</p>}
        </li>
      ))}
    </ol>
  );
}
