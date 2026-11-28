import { topicsToBuild, type Unit, type UnitTopic } from "@learning-os/schema";
import { ArrowDown, ArrowUp, ChevronRight, Plus, Trash2, X } from "lucide-react";
import { useState } from "react";
import { topicRef, type TopicMatches } from "@/catalog/useTopicMatches";
import { cn } from "@/lib/utils";

/**
 * The review's topic picker (agent rework plan 3.4, C6): each unit opens to its topics. A topic can be left out, marked as
 * already known, renamed, moved, removed or added. Each included topic says whether it is in the shared catalog ("Ready now")
 * or will be written by the build, so the cost is visible before anything is built.
 */

const MAX_TOPICS = 40;

type TopicStatus = "ready" | "write" | "known" | "out";

export function topicStatus(t: UnitTopic, ready: boolean): TopicStatus {
  if (t.known) return "known";
  if (t.included === false) return "out";
  return ready ? "ready" : "write";
}

/** Counts across a course: ready now, to be written, and left out or known. */
export function topicCounts(units: readonly Pick<Unit, "id" | "topics">[], state: Pick<TopicMatches, "matches">): { ready: number; write: number; skipped: number } {
  let ready = 0;
  let write = 0;
  let skipped = 0;
  for (const u of units) {
    for (const t of u.topics) {
      const s = topicStatus(t, state.matches.has(topicRef(u.id, t.id)));
      if (s === "ready") ready++;
      else if (s === "write") write++;
      else skipped++;
    }
  }
  return { ready, write, skipped };
}

/** One line over the units: how many topics are ready, how many will be written. Fixed height, so nothing moves. */
export function CatalogSummary({ course, state }: { course: { units: readonly Pick<Unit, "id" | "topics">[] }; state: TopicMatches }) {
  const c = topicCounts(course.units, state);
  if (!state.available || c.ready + c.write === 0) return null;
  return (
    <p className="flex min-h-5 flex-wrap gap-x-4 text-small text-ink-2" aria-live="polite">
      {state.checking ? (
        "Checking which topics are ready…"
      ) : (
        <>
          <span className={cn(c.ready > 0 && "font-medium text-success")}>{c.ready} ready now</span>
          <span>{c.write} will be written</span>
          {c.skipped ? <span>{c.skipped} left out</span> : null}
        </>
      )}
    </p>
  );
}

const STATUS_LABEL: Record<TopicStatus, string> = { ready: "Ready now", write: "Will be written", known: "Known", out: "Left out" };

let added = 0;
const newTopicId = (topics: readonly UnitTopic[]): string => {
  const ids = new Set(topics.map((t) => t.id));
  let id = `t-new-${++added}`;
  while (ids.has(id)) id = `t-new-${++added}`;
  return id;
};

interface UnitRowProps {
  unit: Unit;
  index: number;
  count: number;
  dependsOnEarlier: boolean;
  state: TopicMatches;
  onRename: (title: string) => void;
  onTopics: (topics: UnitTopic[]) => void;
  onMove: (d: -1 | 1) => void;
  onDelete: () => void;
}

/** A unit: its title and actions, and (collapsed until opened) its topics. */
export function UnitRow({ unit: u, index: i, count, dependsOnEarlier, state, onRename, onTopics, onMove, onDelete }: UnitRowProps) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const building = topicsToBuild(u.topics);
  const readyHere = state.available && !state.checking ? building.filter((t) => state.matches.has(topicRef(u.id, t.id))).length : 0;
  const listId = `topics-${u.id}`;

  const setTopic = (k: number, patch: Partial<UnitTopic>) => onTopics(u.topics.map((t, j) => (j === k ? { ...t, ...patch } : t)));
  const moveTopic = (k: number, d: -1 | 1) => {
    const j = k + d;
    if (j < 0 || j >= u.topics.length) return;
    const next = [...u.topics];
    [next[k], next[j]] = [next[j]!, next[k]!];
    onTopics(next);
  };
  const addTopic = () => {
    const title = draft.trim().slice(0, 120);
    if (!title || u.topics.length >= MAX_TOPICS) return;
    onTopics([...u.topics, { id: newTopicId(u.topics), title }]);
    setDraft("");
  };

  const details = [
    u.weeks,
    u.hours ? `about ${Math.round(u.hours)} h` : null,
    u.topics.length ? `${building.length} of ${u.topics.length} ${u.topics.length === 1 ? "topic" : "topics"}` : null,
    readyHere ? `${readyHere} ready now` : null,
    dependsOnEarlier ? "builds on earlier units" : null,
  ].filter((d): d is string => Boolean(d));

  return (
    <li>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 p-2 sm:flex-nowrap">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={listId}
          aria-label={`${open ? "Hide" : "Show"} topics of ${u.title}`}
          onClick={() => setOpen((o) => !o)}
          className="grid size-9 shrink-0 place-items-center rounded-full text-ink-2 hover:bg-surface-2 pointer-coarse:size-11"
        >
          <ChevronRight aria-hidden="true" className={cn("size-4 transition-transform", open && "rotate-90")} />
        </button>
        <span className="w-5 text-center text-small tabular-nums text-ink-2">{i + 1}</span>
        <div className="min-w-0 basis-[calc(100%-5rem)] sm:flex-1 sm:basis-0">
          <input aria-label={`Unit ${i + 1} title`} value={u.title} onChange={(e) => onRename(e.target.value)} maxLength={120} className="h-9 w-full rounded border border-transparent bg-transparent px-1.5 text-body hover:border-line focus:border-ink pointer-coarse:h-11" />
          <div className="flex flex-wrap gap-x-3 px-1.5 text-caption text-ink-2">{details.length ? details.map((d) => <span key={d}>{d}</span>) : "No topics listed"}</div>
        </div>
        <div className="ml-auto flex items-center">
          <button type="button" aria-label={`Move ${u.title} up`} disabled={i === 0} onClick={() => onMove(-1)} className="grid size-9 place-items-center rounded-full text-ink-2 hover:bg-surface-2 disabled:opacity-30 pointer-coarse:size-11">
            <ArrowUp aria-hidden="true" className="size-4" />
          </button>
          <button type="button" aria-label={`Move ${u.title} down`} disabled={i === count - 1} onClick={() => onMove(1)} className="grid size-9 place-items-center rounded-full text-ink-2 hover:bg-surface-2 disabled:opacity-30 pointer-coarse:size-11">
            <ArrowDown aria-hidden="true" className="size-4" />
          </button>
          <button type="button" aria-label={`Delete ${u.title}`} onClick={onDelete} className="grid size-9 place-items-center rounded-full text-ink-2 hover:bg-surface-2 hover:text-danger pointer-coarse:size-11">
            <Trash2 aria-hidden="true" className="size-4" />
          </button>
        </div>
      </div>
      {open && (
        <div id={listId} className="border-t border-line px-2 pb-2 pt-1">
          <ul aria-label={`Topics of ${u.title}`} className="flex flex-col">
            {u.topics.map((t, k) => {
              const match = state.matches.get(topicRef(u.id, t.id));
              const status = topicStatus(t, Boolean(match));
              const included = t.included !== false;
              return (
                <li key={t.id} className="flex items-start gap-2 py-1">
                  <input type="checkbox" checked={included} onChange={(e) => setTopic(k, { included: e.target.checked })} aria-label={`Include ${t.title}`} className="mt-2 size-4 shrink-0 pointer-coarse:mt-3.5 pointer-coarse:size-6" />
                  <div className="min-w-0 flex-1">
                    <input
                      aria-label={`Topic ${k + 1} of ${u.title}`}
                      value={t.title}
                      onChange={(e) => setTopic(k, { title: e.target.value })}
                      maxLength={120}
                      className={cn("h-8 w-full rounded border border-transparent bg-transparent px-1.5 text-small hover:border-line focus:border-ink pointer-coarse:h-11", (!included || t.known) && "text-ink-2 line-through decoration-ink-2/50")}
                    />
                    <div className="flex flex-wrap items-center gap-x-2 px-1.5 text-caption text-ink-2">
                      {/* Kept in place while the catalog is asked, so the row does not move when the answer comes. */}
                      <span className={cn(status === "ready" && "font-medium text-success", (!state.available || state.checking) && "invisible")}>{STATUS_LABEL[status]}</span>
                      {match && !match.exact && status === "ready" && <span className="truncate">as “{match.title}”</span>}
                      <button
                        type="button"
                        aria-pressed={Boolean(t.known)}
                        aria-label={`I know ${t.title} already`}
                        onClick={() => setTopic(k, { known: !t.known })}
                        className={cn("h-6 rounded-full px-2 pointer-coarse:h-11", t.known ? "bg-ink text-paper" : "hover:bg-surface-2 hover:text-ink")}
                      >
                        I know this
                      </button>
                      <button type="button" aria-label={`Move ${t.title} up`} disabled={k === 0} onClick={() => moveTopic(k, -1)} className="grid size-6 place-items-center rounded-full hover:bg-surface-2 disabled:opacity-30 pointer-coarse:size-11">
                        <ArrowUp aria-hidden="true" className="size-3.5" />
                      </button>
                      <button type="button" aria-label={`Move ${t.title} down`} disabled={k === u.topics.length - 1} onClick={() => moveTopic(k, 1)} className="grid size-6 place-items-center rounded-full hover:bg-surface-2 disabled:opacity-30 pointer-coarse:size-11">
                        <ArrowDown aria-hidden="true" className="size-3.5" />
                      </button>
                    </div>
                  </div>
                  <button type="button" aria-label={`Remove ${t.title}`} onClick={() => onTopics(u.topics.filter((_, j) => j !== k))} className="grid size-8 shrink-0 place-items-center rounded-full text-ink-2 hover:bg-surface-2 hover:text-danger pointer-coarse:size-11">
                    <X aria-hidden="true" className="size-3.5" />
                  </button>
                </li>
              );
            })}
          </ul>
          <form
            className="mt-1 flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              addTopic();
            }}
          >
            <Plus aria-hidden="true" className="ml-0.5 size-4 shrink-0 text-ink-2" />
            <input value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={120} placeholder="Add a topic" aria-label={`Add a topic to ${u.title}`} className="h-8 min-w-0 flex-1 rounded border border-transparent bg-transparent px-1.5 text-small hover:border-line focus:border-ink pointer-coarse:h-11" />
            {draft.trim() && (
              <button type="submit" className="h-8 rounded-full px-3 text-caption font-medium text-ink hover:bg-surface-2 pointer-coarse:h-11">
                Add
              </button>
            )}
          </form>
        </div>
      )}
    </li>
  );
}
