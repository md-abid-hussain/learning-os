import { TriangleAlert } from "lucide-react";
import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { db as device } from "@/data/db";
import type { Pack } from "@learning-os/schema";
import { cn } from "@/lib/utils";
import { listAssignments, type AssignmentRow } from "../lib/assignments";
import { packTitles } from "../lib/classPacks";
import { ACTIVE_WINDOW_MS, LEVEL_NAME, computeInsights, insightsCsv, loadProgress, type Insights } from "../lib/insights";
import { listMembers, memberLabel, type MemberRow } from "../lib/groups";
import { groupMessage, useLoad } from "../lib/useLoad";
import { SUMMARY, SummaryChevron } from "./SummaryChevron";
import type { ClassView } from "../ClassroomPage";
import { Select } from "./Select";
import { displayLocale } from "@/lib/locale";

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  const link = Object.assign(document.createElement("a"), { href: url, download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * The banner over the heat map. One or two weak concepts are named; more than two would be a run-on sentence of titles, so they are
 * counted and the table, which marks each one with a warning, is where to look.
 */
export function weakSentence(titles: readonly string[]): string {
  const why = "at least half of the learners who started are below Practising";
  if (titles.length <= 2) return `${titles.join(" and ")} ${titles.length === 1 ? "is" : "are"} weak: ${why}.`;
  return `${titles.length} concepts are weak: ${why}. They are marked in the table.`;
}

/** Insights: for a unit the class was given, who has started, mastery by concept (heatmap), who has not been active. Reads only the progress summaries learners' devices write: levels and counts, never answers or notes. Collapsed until opened. */
export function InsightsPanel({ cls }: { cls: ClassView }) {
  return (
    <section aria-labelledby="insights-h" className="flex flex-col gap-4">
      <h2 id="insights-h" className="text-h3">Insights</h2>
      <Body cls={cls} />
    </section>
  );
}

function Body({ cls }: { cls: ClassView }) {
  const { db, membership } = cls;
  const units = useLoad(async () => {
    if (!db) return [] as { packId: string; title: string }[];
    const rows: AssignmentRow[] = await listAssignments(db, membership.id);
    const ids = [...new Set(rows.map((r) => r.packId))];
    const titles = await packTitles(db, membership.id, ids);
    return ids.map((packId) => ({ packId, title: titles[packId] ?? packId }));
  }, `units:${membership.id}`);
  const list = units.load.status === "ready" ? units.load.value : [];
  const [chosen, setChosen] = useState("");
  const packId = chosen || list[0]?.packId || "";
  const members = useLoad(() => (db ? listMembers(db, membership.id) : Promise.resolve([] as MemberRow[])), `members:${membership.id}`);
  const concepts = useLoad(async () => {
    const row = packId ? await device.packs.get(packId) : undefined;
    return ((row?.pack as Pack | undefined)?.concepts ?? []).map((c) => ({ id: c.id, title: c.title }));
  }, `concepts:${packId}`);
  const progress = useLoad(() => (db && packId ? loadProgress(db, membership.id, packId) : Promise.resolve([])), `progress:${membership.id}:${packId}`);
  const learners = useMemo(() => (members.load.status === "ready" ? members.load.value.filter((m) => m.role === "learner").map((m) => ({ uid: m.uid, name: memberLabel(m.displayName) })) : []), [members.load]);
  const insights = useMemo(
    () => (concepts.load.status === "ready" && progress.load.status === "ready" && members.load.status === "ready" ? computeInsights({ concepts: concepts.load.value, learners, summaries: progress.load.value, now: Date.now() }) : null),
    [concepts.load, progress.load, members.load.status, learners],
  );

  if (units.load.status === "loading") return <div className="h-16 animate-pulse rounded-[12px] bg-surface-2" aria-hidden />;
  if (list.length === 0) return <p className="text-small text-ink-2">Assign a unit first. Insights show how the class is doing on the units you assign.</p>;
  const failed = [members.load, progress.load].find((l) => l.status === "error");
  const weak = insights?.concepts.filter((c) => c.weak) ?? [];
  return (
    <div className="flex flex-col gap-4">
      <label className="flex flex-col gap-1 text-caption text-ink-2">
        Unit
        <Select value={packId} onChange={(e) => setChosen(e.target.value)} className="w-72 max-w-full">
          {list.map((u) => (
            <option key={u.packId} value={u.packId}>
              {u.title}
            </option>
          ))}
        </Select>
      </label>
      {failed?.status === "error" && (
        <p className="text-small text-ink-2">
          The progress could not be read. {groupMessage({ code: failed.code })}{" "}
          <button type="button" className="underline" onClick={() => (members.reload(), progress.reload())}>Try again</button>
        </p>
      )}
      {!insights && !failed && <div className="h-32 animate-pulse rounded-[12px] bg-surface-2" aria-hidden />}
      {insights && concepts.load.status === "ready" && concepts.load.value.length === 0 && <p className="text-small text-ink-2">This unit is not on this device, so its concepts cannot be listed. Open the course it came from on this device.</p>}
      {insights && insights.learners === 0 && <p className="text-small text-ink-2">No learners have joined yet. Share the invite link.</p>}
      {insights && insights.learners > 0 && concepts.load.status === "ready" && concepts.load.value.length > 0 && (
        <>
          <dl className="grid grid-cols-2 gap-3 min-[720px]:grid-cols-5">
            <Stat label="Started" value={`${insights.started}/${insights.learners}`} note={insights.started < insights.learners ? `${insights.learners - insights.started} have not opened it` : "Everyone has opened it"} />
            <Stat label="Active this week" value={`${insights.activeThisWeek}/${insights.learners}`} note={`Last ${ACTIVE_WINDOW_MS / 86_400_000} days`} />
            <Stat label="Average mastery" value={insights.averageLevel === null ? "–" : insights.averageLevel.toFixed(1)} note={insights.averageLevel === null ? "Nobody has started" : (LEVEL_NAME[Math.round(insights.averageLevel)] ?? "")} />
            <Stat label="AI on devices" value={insights.ai.share === null ? "–" : `${Math.round(insights.ai.share * 100)}%`} note={insights.ai.share === null ? "Not enough activity yet" : `${insights.ai.onDevice} of ${insights.ai.onDevice + insights.ai.inCloud} steps`} />
            <Stat label="Weak concepts" value={insights.started === 0 ? "–" : String(weak.length)} note={insights.started === 0 ? "Nobody has practised yet" : `Half of those who started are below Practising${insights.notStarted > 0 ? `, ${insights.notStarted} ${insights.notStarted === 1 ? "hasn't" : "haven't"} started` : ""}`} />
          </dl>
          {insights.started === 0 ? (
            <p className="text-small text-ink-2">Nobody has practised yet. Mastery appears here after learners start this unit.</p>
          ) : (
            <>
              {weak.length > 0 && (
                <p role="status" className="flex items-start gap-2 rounded-[8px] bg-warn-soft px-3 py-2.5 text-small text-ink">
                  <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
                  {weakSentence(weak.map((c) => c.title))}
                </p>
              )}
              <div className="flex items-center justify-between gap-2">
                <p className="text-caption text-ink-2">{LEVEL_NAME.map((n, i) => `${i} ${n}`).join(", ")}, – not opened</p>
                <Button variant="ghost" size="sm" onClick={() => download(`${membership.name}-mastery.csv`, insightsCsv(insights))}>Export</Button>
              </div>
              <Heatmap key={packId + insights.rows.length} insights={insights} caption={`${membership.name} mastery by concept. Numbers are mastery levels from 0 to 4.`} />
            </>
          )}
          {insights.inactive.length > 0 && (
            <details className="group rounded-[12px] border border-line">
              <summary className={SUMMARY}>
                Not active this week ({insights.inactive.length})
                <SummaryChevron />
              </summary>
              <ul className="divide-y divide-line border-t border-line">
                {insights.inactive.map((l) => (
                  <li key={l.uid} className="flex flex-wrap justify-between gap-2 px-4 py-2.5 text-small">
                    <span className="break-words">{l.name}</span>
                    <span className="text-ink-2">{l.lastActive ? `Last active ${new Date(l.lastActive).toLocaleDateString(displayLocale(), { day: "numeric", month: "short" })}` : "Has not opened the unit"}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
          <p className="text-caption text-ink-2">You see mastery levels and activity. Answers and learners' notes are never shown to teachers.</p>
        </>
      )}
    </div>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-[10px] border border-line px-3 py-2.5">
      <dt className="text-caption text-ink-2">{label}</dt>
      <dd className="text-h3">{value}</dd>
      <dd className="text-caption text-ink-2">{note}</dd>
    </div>
  );
}

/** The heatmap: a grid with one tab stop; arrows move between cells, Home and End jump within a row. */
function Heatmap({ insights, caption }: { insights: Insights; caption: string }) {
  const [at, setAt] = useState<[number, number]>([0, 0]);
  const refs = useRef(new Map<string, HTMLButtonElement>());
  const rows = insights.rows.length;
  const cols = insights.concepts.length;
  const focus = (r: number, c: number) => {
    setAt([r, c]);
    refs.current.get(`${r}:${c}`)?.focus();
  };
  function onKey(event: KeyboardEvent, r: number, c: number) {
    const moves: Record<string, [number, number]> = {
      ArrowRight: [r, Math.min(cols - 1, c + 1)],
      ArrowLeft: [r, Math.max(0, c - 1)],
      ArrowDown: [Math.min(rows - 1, r + 1), c],
      ArrowUp: [Math.max(0, r - 1), c],
      Home: event.ctrlKey ? [0, 0] : [r, 0],
      End: event.ctrlKey ? [rows - 1, cols - 1] : [r, cols - 1],
    };
    const next = moves[event.key];
    if (next) {
      event.preventDefault();
      focus(...next);
    }
  }
  return (
    <div className="overflow-x-auto">
      <table role="grid" className="w-full border-collapse text-small">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            <th scope="col" className="p-2 text-left text-caption font-medium text-ink-2">Learner</th>
            {insights.concepts.map((c) => (
              <th key={c.id} scope="col" className="min-w-24 p-2 text-left text-caption font-medium">
                {c.weak && <TriangleAlert aria-hidden className="mr-1 inline size-3.5" />}
                {c.title}
                {c.weak && <span className="sr-only">, weak</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {insights.rows.map((row, r) => (
            <tr key={row.uid} className="border-t border-line">
              <th scope="row" className="p-2 text-left font-normal">{row.name}</th>
              {row.cells.map((level, c) => (
                <td key={insights.concepts[c]!.id} className="p-1">
                  <button
                    type="button"
                    ref={(el) => void (el ? refs.current.set(`${r}:${c}`, el) : refs.current.delete(`${r}:${c}`))}
                    tabIndex={at[0] === r && at[1] === c ? 0 : -1}
                    onFocus={() => setAt([r, c])}
                    onKeyDown={(e) => onKey(e, r, c)}
                    aria-label={level === null ? `${row.name}, ${insights.concepts[c]!.title}, not opened` : `${row.name}, ${insights.concepts[c]!.title}, ${level} ${LEVEL_NAME[level]}`}
                    className={cn("grid h-[30px] w-full min-w-10 place-items-center rounded-[7px] border border-line font-semibold focus-visible:outline-2 focus-visible:outline-ink", level === null && "text-ink-2")}
                    style={level === null ? undefined : { backgroundColor: `color-mix(in oklab, var(--color-ink) ${level * 18}%, transparent)`, color: level >= 3 ? "var(--color-surface)" : undefined }}
                  >
                    {level === null ? "–" : level}
                  </button>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
