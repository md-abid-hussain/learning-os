import { useMemo } from "react";
import { Link } from "react-router";
import { CircleAlert, Info } from "lucide-react";
import { useRuntime } from "@/ai/runtime";
import { MasteryMeter } from "@/components/study/MasteryMeter";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useViewport } from "@/lib/platform";
import { useTitle } from "@/lib/useTitle";
import { cn } from "@/lib/utils";
import { ACTION_LABEL } from "@/study/overview";
import { conceptActionPath } from "@/study/paths";
import { buildProgress, lastPractised, type ProgressPack, type ProgressView } from "@/study/progress";
import { useWorkspaceStudy } from "@/study/useWorkspaceStudy";
import { useWorkspace } from "@/shell/WorkspaceContext";
import { Page, PageHead } from "./Page";

/**
 * Progress (S3.9): the learner's streak, mastery per concept and pack, this week's activity and the concepts to work on,
 * all worked out on this device from the learner model (plain code, no model call, so no run badge). Works with the network off.
 */
export function Progress() {
  useTitle("Progress");
  const { workspace } = useWorkspace();
  const { online } = useRuntime();
  const study = useWorkspaceStudy(workspace);
  const phone = useViewport() === "phone";
  // Mastery fades with time, so it is worked out again whenever the screen is opened or the learner's events change.
  const now = useMemo(() => Date.now(), [study]);
  const view = useMemo(() => (study.status === "ready" ? buildProgress(study.inputs, now) : null), [study, now]);

  const sub = online ? `${workspace.name} · saved on this device and synced to your account` : `${workspace.name} · saved on this device, will sync when you're back online`;

  return (
    <Page width="wide">
      <PageHead title="Progress" sub={phone ? undefined : sub} />

      {study.status === "loading" && (
        <div role="status" className="space-y-3">
          <p className="sr-only">Loading your progress…</p>
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-48 w-full" />
        </div>
      )}
      {study.status === "error" && (
        <p role="alert" className="text-body text-destructive">
          We couldn't read your progress from this device. Reload the page to try again.
        </p>
      )}

      {view && view.packs.length === 0 && (
        <Empty className="rounded-lg border bg-card">
          <EmptyHeader>
            <EmptyTitle>No packs yet</EmptyTitle>
            <EmptyDescription>Open a pack from your Library and practise a concept to start tracking it.</EmptyDescription>
          </EmptyHeader>
          <Button asChild variant="secondary" className="pointer-coarse:h-11">
            <Link to={`/w/${workspace.id}/library`}>Open Library</Link>
          </Button>
        </Empty>
      )}

      {view && view.packs.length > 0 && (
        <>
          <Stats view={view} phone={phone} />
          {!view.activity && <p className="text-body text-muted-foreground">Practise a concept to start tracking it.</p>}
          {view.activity && <History view={view} now={now} />}
          {view.packs.some((p) => p.weak.length > 0) && <WeakList packs={view.packs} />}
          {view.packs.map((pack) => (phone ? <PackList key={pack.packId} pack={pack} /> : <PackTable key={pack.packId} pack={pack} now={now} />))}
          <p className="flex items-start gap-2 text-body text-muted-foreground">
            <Info aria-hidden className="mt-0.5 size-4 shrink-0" />
            {workspace.type === "personal" ? "Only you can see this." : `Your teachers at ${workspace.name} see your mastery and activity for their packs. Teachers don't see your notes.`}
          </p>
        </>
      )}
    </Page>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <section aria-label={label} className="space-y-1 rounded-lg border bg-card p-4">
      <p className="text-caption text-muted-foreground">{label}</p>
      <p className="font-display text-stat font-semibold tabular-nums">{value}</p>
      <p className="text-caption text-muted-foreground">{note}</p>
    </section>
  );
}

function Stats({ view, phone }: { view: ProgressView; phone: boolean }) {
  const { streak, week } = view;
  const packs = `Across ${view.packs.length} ${view.packs.length === 1 ? "pack" : "packs"}`;
  return (
    <div className="grid grid-cols-2 gap-4 @min-[880px]/stage:grid-cols-4">
      <Stat label="Day streak" value={String(streak.current)} note={streak.longest > streak.current ? `Longest ${streak.longest}` : "Your longest so far"} />
      {!phone && <Stat label="Concepts secure" value={`${view.secure}/${view.total}`} note={packs} />}
      {!phone && <Stat label="Questions this week" value={String(week.answered)} note={`${week.correctFirstTime} correct first time`} />}
      <Stat label="Cards due" value={String(view.cardsDue)} note={`Next 24 hours: ${view.cardsDueNextDay}`} />
    </div>
  );
}

const WEEKDAY = new Intl.DateTimeFormat("en-GB", { weekday: "short" });

/** The last seven days as bars of what was answered or reviewed, with the numbers as text for anyone who can't see the bars. */
function History({ view, now }: { view: ProgressView; now: number }) {
  const days = [...view.history].reverse();
  const max = Math.max(1, ...days.map((d) => d.answered + d.cardReviews));
  return (
    <section aria-labelledby="history-title" className="space-y-3 rounded-lg border bg-card p-4">
      <h2 id="history-title" className="font-display text-title-s font-semibold">
        Last 7 days
      </h2>
      <ol className="grid grid-cols-7 gap-2">
        {days.map((d) => {
          const total = d.answered + d.cardReviews;
          const label = d.daysAgo === 0 ? "Today" : WEEKDAY.format(new Date(now - d.daysAgo * 86_400_000));
          return (
            <li key={d.daysAgo} className="flex flex-col items-center gap-1 text-caption">
              <span className="flex h-16 w-full items-end justify-center" aria-hidden>
                <span className={cn("w-3/5 max-w-6 rounded-t-sm", total > 0 ? "bg-primary" : "bg-muted-strong")} style={{ height: `${Math.max(total > 0 ? 12 : 4, (total / max) * 100)}%` }} />
              </span>
              <span className="text-muted-foreground">{label}</span>
              <span className="tabular-nums">
                {total}
                <span className="sr-only"> {total === 1 ? "question or card" : "questions and cards"} on {label}</span>
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** Concepts started but not yet secure, each with a link into Practice and one into Cards for that concept. */
function WeakList({ packs }: { packs: ProgressPack[] }) {
  return (
    <section aria-labelledby="weak-title" className="space-y-3 rounded-lg border bg-card p-4">
      <h2 id="weak-title" className="font-display text-title-s font-semibold">
        Needs more work
      </h2>
      <ul className="divide-y rounded-md border">
        {packs.flatMap((pack) =>
          pack.weak.map((w) => (
            <li key={`${pack.packId}:${w.conceptId}`} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 p-3 pointer-coarse:min-h-11">
              <div className="min-w-0 space-y-1">
                <p className="flex items-center gap-1.5 font-medium">
                  <CircleAlert aria-hidden className="size-4 text-warning" />
                  {w.title}
                  <span className="text-caption font-normal text-muted-foreground">Weak</span>
                </p>
                <p className="text-caption text-muted-foreground">{packs.length > 1 ? `${pack.title} · ` : ""}Not secure yet</p>
              </div>
              <div className="flex items-center gap-2">
                <Button asChild size="sm" variant="secondary" className="pointer-coarse:h-11">
                  <Link to={conceptActionPath(pack.base, "practise", w.conceptId)} aria-label={`Practise ${w.title}`}>
                    Practise
                  </Link>
                </Button>
                <Button asChild size="sm" variant="ghost" className="pointer-coarse:h-11">
                  <Link to={conceptActionPath(pack.base, "review", w.conceptId)} aria-label={`Cards for ${w.title}`}>
                    Cards
                  </Link>
                </Button>
              </div>
            </li>
          )),
        )}
      </ul>
    </section>
  );
}

function PackHeading({ pack }: { pack: ProgressPack }) {
  return (
    <header className="space-y-1">
      <h2 id={`pack-${pack.packId}`} className="font-display text-title-s font-semibold">
        {pack.title}
      </h2>
      <MasteryMeter level={pack.level} of={pack.title} note={`${pack.secure} of ${pack.total} concepts secure`} />
    </header>
  );
}

function PackTable({ pack, now }: { pack: ProgressPack; now: number }) {
  return (
    <section aria-labelledby={`pack-${pack.packId}`} className="space-y-3 rounded-lg border bg-card p-4">
      <PackHeading pack={pack} />
      <div tabIndex={0} role="region" aria-labelledby={`pack-${pack.packId}`} className="max-h-96 overflow-auto rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <Table>
          <TableHeader className="sticky top-0 bg-card">
            <TableRow>
              <TableHead scope="col">Concept</TableHead>
              <TableHead scope="col">Mastery</TableHead>
              <TableHead scope="col">Last practised</TableHead>
              <TableHead scope="col">
                <span className="sr-only">Action</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {pack.rows.map((row) => {
              const label = ACTION_LABEL[row.action];
              return (
                <TableRow key={row.concept.id}>
                  <TableCell className="font-medium">{row.concept.title}</TableCell>
                  <TableCell>
                    <MasteryMeter compact level={row.mastery.level} of={row.concept.title} />
                  </TableCell>
                  <TableCell className="text-muted-foreground">{lastPractised(row.mastery.evidence.lastSeen, now)}</TableCell>
                  <TableCell className="text-right">
                    <Button asChild size="sm" variant="ghost" className="pointer-coarse:h-11">
                      <Link to={conceptActionPath(pack.base, row.action, row.concept.id)} aria-label={`${label} ${row.concept.title}`}>
                        {label}
                      </Link>
                    </Button>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}

/** On a phone each concept is a name over a meter: no table and no actions. */
function PackList({ pack }: { pack: ProgressPack }) {
  return (
    <section aria-labelledby={`pack-${pack.packId}`} className="space-y-3 rounded-lg border bg-card p-4">
      <PackHeading pack={pack} />
      <ul className="space-y-3">
        {pack.rows.map((row) => (
          <li key={row.concept.id} className="space-y-1">
            <p className="font-medium">{row.concept.title}</p>
            <MasteryMeter compact level={row.mastery.level} of={row.concept.title} />
          </li>
        ))}
      </ul>
    </section>
  );
}
