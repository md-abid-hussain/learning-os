import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useSearchParams } from "react-router";
import { TriangleAlert } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { useTitle } from "@/lib/useTitle";
import { getPackRepository, usePackList } from "@/packs/store";
import { useWorkspace } from "@/shell/WorkspaceContext";
import { listBatches, listMembers, type BatchRow, type MemberRow } from "@/workspace/groups";
import { ACTIVE_WINDOW_MS, LEVEL_NAME, computeInsights, insightsCsv, loadProgress } from "@/workspace/insights";
import { groupMessage, useLoad } from "@/workspace/useLoad";
import { useGroup } from "@/workspace/useGroup";
import { Page, PageHead } from "../Page";

const SELECT = "h-9 w-full rounded-md border bg-transparent px-3 text-body pointer-coarse:h-11";

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  const link = Object.assign(document.createElement("a"), { href: url, download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Insights (S4.4), the numbers part: for a batch and a pack, who has started, mastery by concept, and who has not been
 * active. It reads only the progress summaries learners' devices write: levels and counters, never answers, notes or events.
 */
export function Insights() {
  useTitle("Insights");
  const { db, workspace } = useGroup();
  const { workspace: wsState } = useWorkspace();
  const [params, setParams] = useSearchParams();
  const batches = useLoad(() => (db ? listBatches(db, workspace.id) : Promise.resolve([] as BatchRow[])), `batches:${workspace.id}`);
  const members = useLoad(() => (db ? listMembers(db, workspace.id) : Promise.resolve([] as MemberRow[])), `members:${workspace.id}`);
  const { load: packsLoad } = usePackList(wsState);
  const packs = packsLoad.status === "ready" ? packsLoad.value.filter((p) => p.origin === "cloud") : [];
  const batchList = batches.load.status === "ready" ? batches.load.value : [];
  const batchId = params.get("batch") ?? batchList[0]?.id ?? "";
  const packId = params.get("pack") ?? packs[0]?.packId ?? "";
  const batch = batchList.find((b) => b.id === batchId);

  const concepts = useLoad(
    async () => (packId ? ((await getPackRepository().get(workspace.id, packId))?.pack.concepts.map((c) => ({ id: c.id, title: c.title })) ?? []) : []),
    `concepts:${workspace.id}:${packId}`,
  );
  const progress = useLoad(() => (db && packId ? loadProgress(db, workspace.id, packId) : Promise.resolve([])), `progress:${workspace.id}:${packId}`);

  const learners = useMemo(
    () => (members.load.status === "ready" ? members.load.value.filter((m) => m.role === "learner" && m.batchIds.includes(batchId)).map((m) => ({ uid: m.uid, name: m.displayName ?? "Learner" })) : []),
    [members.load, batchId],
  );
  const conceptList = concepts.load.status === "ready" ? concepts.load.value : null;
  const summaries = progress.load.status === "ready" ? progress.load.value : null;
  const insights = useMemo(
    () => (conceptList && summaries && members.load.status === "ready" ? computeInsights({ concepts: conceptList, learners, summaries, now: Date.now() }) : null),
    [conceptList, summaries, members.load.status, learners],
  );
  const weak = insights?.concepts.filter((c) => c.weak) ?? [];
  const set = (key: "batch" | "pack", value: string) => setParams((p) => (p.set(key, value), p), { replace: true });

  return (
    <Page width="wide">
      <PageHead
        title="Insights"
        sub={batch && packId ? `${batch.name} · ${packs.find((p) => p.packId === packId)?.title ?? packId} · ${learners.length} ${learners.length === 1 ? "learner" : "learners"}` : `Where a batch is in ${workspace.name}`}
        action={
          <div className="flex flex-wrap gap-2">
            <label className="w-48">
              <span className="sr-only">Batch</span>
              <select aria-label="Batch" value={batchId} onChange={(e) => set("batch", e.target.value)} className={SELECT}>
                {batchList.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="w-56">
              <span className="sr-only">Pack</span>
              <select aria-label="Pack" value={packId} onChange={(e) => set("pack", e.target.value)} className={SELECT}>
                {packs.map((p) => (
                  <option key={p.packId} value={p.packId}>
                    {p.title}
                  </option>
                ))}
              </select>
            </label>
          </div>
        }
      />

      {batches.load.status === "ready" && batchList.length === 0 && (
        <Empty className="rounded-lg border bg-card">
          <EmptyHeader>
            <h2 className="font-display text-title-s font-semibold">No batches yet</h2>
            <EmptyDescription>Create a batch and invite learners to it, then assign a pack. Their progress shows here.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent />
        </Empty>
      )}
      {packsLoad.status === "ready" && packs.length === 0 && batchList.length > 0 && (
        <Alert variant="neutral" role="status">
          <AlertTitle>Publish a pack first</AlertTitle>
          <AlertDescription className="text-foreground">Insights read the progress learners make on a published pack. Packs you published from this device appear in the Pack list.</AlertDescription>
        </Alert>
      )}
      {(members.load.status === "error" || progress.load.status === "error") && (
        <Alert variant="neutral" role="status">
          <AlertTitle>The progress couldn't be read</AlertTitle>
          <AlertDescription className="space-y-2 text-foreground">
            <p>{groupMessage({ code: members.load.status === "error" ? members.load.code : progress.load.status === "error" ? progress.load.code : "offline" })}</p>
            <Button size="sm" onClick={() => (members.reload(), progress.reload())}>
              Try again
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {batchId && packId && !insights && members.load.status !== "error" && progress.load.status !== "error" && <Skeleton className="h-40 w-full" aria-hidden />}

      {insights && insights.learners === 0 && (
        <Empty className="rounded-lg border bg-card">
          <EmptyHeader>
            <h2 className="font-display text-title-s font-semibold">No learners in this batch</h2>
            <EmptyDescription>Invite learners to {batch?.name ?? "this batch"} from the Batches screen.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent />
        </Empty>
      )}

      {insights && insights.learners > 0 && (
        <>
          <dl className="grid gap-3 @min-[560px]/stage:grid-cols-2 @min-[880px]/stage:grid-cols-5">
            <Stat label="Started" value={`${insights.started}/${insights.learners}`} note={insights.started < insights.learners ? `${insights.learners - insights.started} haven't opened the pack` : "Everyone has opened it"} />
            <Stat label="Active this week" value={`${insights.activeThisWeek}/${insights.learners}`} note={`In the last ${ACTIVE_WINDOW_MS / 86_400_000} days`} />
            <Stat label="Average mastery" value={insights.averageLevel === null ? "–" : insights.averageLevel.toFixed(1)} note={insights.averageLevel === null ? "Nobody has started" : (LEVEL_NAME[Math.round(insights.averageLevel)] ?? "")} />
            <Stat
              label="AI on devices"
              value={insights.ai.share === null ? "–" : `${Math.round(insights.ai.share * 100)}%`}
              note={insights.ai.share === null ? "Not enough activity yet" : `${insights.ai.onDevice} of ${insights.ai.onDevice + insights.ai.inCloud} AI-assisted study steps`}
            />
            <Stat label="Weak concepts" value={String(weak.length)} note="Half the batch below Practising" />
          </dl>

          {insights.started === 0 ? (
            <Empty className="rounded-lg border bg-card">
              <EmptyHeader>
                <h2 className="font-display text-title-s font-semibold">No practice yet</h2>
                <EmptyDescription>Mastery appears here after learners start this pack.</EmptyDescription>
              </EmptyHeader>
              <EmptyContent />
            </Empty>
          ) : (
            <>
              {weak.length > 0 && (
                <Alert variant="warning" role="status">
                  <TriangleAlert aria-hidden />
                  <AlertTitle>{weak.map((c) => c.title).join(" and ")} {weak.length === 1 ? "is" : "are"} weak</AlertTitle>
                  <AlertDescription className="text-foreground">
                    At least half of the learners in {batch?.name} are below Practising on {weak.length === 1 ? "this concept" : "these concepts"}, counting those who haven't opened it.
                  </AlertDescription>
                </Alert>
              )}
              <section aria-labelledby="mastery-h" className="space-y-3 rounded-lg border bg-card p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 id="mastery-h" className="font-display text-title-s font-semibold">
                      Mastery by concept
                    </h2>
                    <p className="text-caption text-muted-foreground">Weak concepts are flagged</p>
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => download(`${batch?.name ?? "batch"}-mastery.csv`, insightsCsv(insights))} className="pointer-coarse:h-11">
                    Export
                  </Button>
                </div>
                <Heatmap insights={insights} caption={`${batch?.name ?? "Batch"} mastery by concept. Numbers are mastery levels from 0 to 4.`} />
                <p className="text-caption text-muted-foreground">{LEVEL_NAME.map((n, i) => `${i} ${n}`).join(" · ")} · – Not opened</p>
              </section>
            </>
          )}

          {insights.inactive.length > 0 && (
            <section aria-labelledby="inactive-h" className="space-y-2">
              <h2 id="inactive-h" className="font-display text-title-s font-semibold">
                Not active this week
              </h2>
              <ul className="divide-y rounded-lg border bg-card">
                {insights.inactive.map((l) => (
                  <li key={l.uid} className="flex flex-wrap justify-between gap-2 p-3 text-body">
                    <span className="break-words">{l.name}</span>
                    <span className="text-muted-foreground">{l.lastActive ? `Last active ${new Date(l.lastActive).toLocaleDateString(undefined, { day: "numeric", month: "short" })}` : "Hasn't opened the pack"}</span>
                  </li>
                ))}
              </ul>
              <p className="text-caption text-muted-foreground">You see mastery levels and activity for packs in this workspace. Answers and learners' notes aren't shown to teachers.</p>
            </section>
          )}
        </>
      )}
    </Page>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="space-y-1 rounded-lg border bg-card p-4">
      <dt className="text-caption text-muted-foreground">{label}</dt>
      <dd className="font-display text-title-l font-semibold">{value}</dd>
      <dd className="text-caption text-muted-foreground">{note}</dd>
    </div>
  );
}

/** The heatmap: a grid with one tab stop; arrows move between cells (roving tabindex), Home and End jump within a row. */
function Heatmap({ insights, caption }: { insights: NonNullable<ReturnType<typeof computeInsights>>; caption: string }) {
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
      <table role="grid" className="w-full border-collapse text-body">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            <th scope="col" className="p-2 text-left text-caption font-medium text-muted-foreground">
              Learner
            </th>
            {insights.concepts.map((c) => (
              <th key={c.id} scope="col" className="min-w-24 p-2 text-left text-caption font-medium">
                {c.weak && <TriangleAlert aria-hidden className="mr-1 inline size-3.5 text-warning" />}
                {c.title}
                {c.weak && <span className="sr-only">, weak</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {insights.rows.map((row, r) => (
            <tr key={row.uid} className="border-t">
              <th scope="row" className="p-2 text-left font-normal">
                {row.name}
              </th>
              {row.cells.map((level, c) => (
                <td key={insights.concepts[c]!.id} className="p-1">
                  <button
                    type="button"
                    ref={(el) => void (el ? refs.current.set(`${r}:${c}`, el) : refs.current.delete(`${r}:${c}`))}
                    tabIndex={at[0] === r && at[1] === c ? 0 : -1}
                    onFocus={() => setAt([r, c])}
                    onKeyDown={(e) => onKey(e, r, c)}
                    aria-label={level === null ? `${row.name}, ${insights.concepts[c]!.title}, not opened` : `${row.name}, ${insights.concepts[c]!.title}, ${level} ${LEVEL_NAME[level]}`}
                    className="grid h-9 w-full min-w-10 place-items-center rounded border text-body font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:h-11"
                    style={level === null ? undefined : { backgroundColor: `color-mix(in oklab, var(--primary) ${level * 22}%, transparent)` }}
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
