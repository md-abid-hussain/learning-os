import { useMemo, useState } from "react";
import { Link } from "react-router";
import { ChevronRight, Headphones } from "lucide-react";
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { Markdown } from "@/components/Markdown";
import { MasteryMeter } from "@/components/study/MasteryMeter";
import { usePackTabs } from "@/components/study/PackNav";
import { OfflineTick, PackTabs } from "@/components/study/PackTabs";
import { useTitle } from "@/lib/useTitle";
import { useViewport } from "@/lib/platform";
import { ACTION_LABEL, conceptRows, continueTarget, packLevel, secureCount, type ConceptAction, type ConceptRow } from "@/study/overview";
import { conceptActionPath, learnPath, listenPath } from "@/study/paths";
import { PackNotes } from "@/components/study/PackNotes";
import { StudyCoach } from "@/components/study/StudyCoach";
import { Page } from "../Page";
import { usePack } from "./PackLayout";

/**
 * Pack home (S3.3): where the learner left off, and every concept with its mastery and the one next thing to do with it.
 * Mastery comes from the local event log, so it shows with the network off. The only AI output on this screen is the study
 * coach's answer, which needs the cloud and is labelled as such.
 */
export function PackHome() {
  const { pack, stored, state, base, workspaceId } = usePack();
  const tabs = usePackTabs();
  const phone = useViewport() === "phone";
  useTitle(pack.title);

  // Mastery fades with time, so it is worked out again whenever the screen is opened or an event arrives.
  const now = useMemo(() => Date.now(), [state]);
  const rows = useMemo(() => conceptRows(pack, state, now), [pack, state, now]);
  const target = useMemo(() => continueTarget(pack, state, now), [pack, state, now]);
  const targetRow = rows.find((row) => row.concept.id === target.conceptId) ?? rows[0]!;
  const secure = secureCount(rows);
  const [notesVersion, setNotesVersion] = useState(0);

  const meta = `${pack.concepts.length} ${pack.concepts.length === 1 ? "concept" : "concepts"} · ${pack.questions.length} ${pack.questions.length === 1 ? "question" : "questions"}`;

  return (
    <Page>
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink asChild>
              <Link to={`/w/${workspaceId}/library`}>Library</Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>{pack.title}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0 space-y-1">
          <p className="font-mono text-caption text-muted-foreground">
            {pack.level}
            {phone ? "" : ` · Version ${stored.version}`}
          </p>
          <h1 tabIndex={-1} className="font-display text-title-l font-semibold outline-none max-[599px]:text-[22px] max-[599px]:leading-[30px]">
            {pack.title}
          </h1>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-body text-muted-foreground">
            <OfflineTick />
            <span>{meta}</span>
          </p>
        </div>
        <MasteryMeter level={packLevel(rows)} note={`${secure} of ${rows.length} concepts secure`} of={pack.title} />
      </header>

      <PackTabs title={pack.title} tabs={tabs} />

      <div className="space-y-6">
        <ContinueCard base={base} row={targetRow} target={target} />
        <Button asChild variant="outline" className="pointer-coarse:h-11 max-[599px]:w-full">
          <Link to={listenPath(base)}>
            <Headphones aria-hidden />
            Listen
          </Link>
        </Button>
        <StudyCoach workspaceId={workspaceId} onSaved={() => setNotesVersion((n) => n + 1)} />
        <ConceptList base={base} rows={rows} phone={phone} />
      </div>
      <PackNotes workspaceId={workspaceId} packId={stored.packId} version={notesVersion} />
    </Page>
  );
}

function ContinueCard({ base, row, target }: { base: string; row: ConceptRow; target: ReturnType<typeof continueTarget> }) {
  const line = target.fresh
    ? "Start with the first concept"
    : target.partWayThroughLearn
      ? "You stopped halfway through Learn"
      : target.action === "practise"
        ? "Keep practising this concept"
        : target.action === "review"
          ? "Review it before it fades"
          : "Pick up where you left off";
  return (
    <section aria-labelledby="continue-title" className="flex flex-wrap items-center justify-between gap-4 rounded-lg border bg-card p-4 min-[600px]:p-5">
      <div className="min-w-0 space-y-1">
        <p className="text-caption font-medium uppercase tracking-wide text-muted-foreground">Continue</p>
        <h2 id="continue-title" className="font-display text-title-s font-semibold">
          {row.concept.title}
        </h2>
        <p className="text-body text-muted-foreground">{line}</p>
      </div>
      <Button asChild size="lg" className="pointer-coarse:h-11 max-[599px]:w-full">
        <Link to={conceptActionPath(base, target.action, row.concept.id)}>{target.fresh ? "Start" : "Continue"}</Link>
      </Button>
    </section>
  );
}

function ConceptList({ base, rows, phone }: { base: string; rows: ConceptRow[]; phone: boolean }) {
  return (
    <section aria-labelledby="concepts-title" className="space-y-3">
      <h2 id="concepts-title" className="font-display text-title-s font-semibold">
        Concepts
      </h2>
      <ol className="divide-y rounded-lg border bg-card">
        {rows.map((row) => (
          <li key={row.concept.id}>{phone ? <PhoneRow base={base} row={row} /> : <WideRow base={base} row={row} />}</li>
        ))}
      </ol>
    </section>
  );
}

function WideRow({ base, row }: { base: string; row: ConceptRow }) {
  const label = ACTION_LABEL[row.action];
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 pointer-coarse:min-h-11">
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="font-medium">{row.concept.title}</p>
        <div className="text-caption text-muted-foreground">
          <Markdown inline>{row.concept.summary}</Markdown>
        </div>
      </div>
      <div className="flex items-center gap-4 @max-[559px]/stage:w-full @max-[559px]/stage:justify-between">
        <MasteryMeter compact level={row.mastery.level} of={row.concept.title} />
        <Button asChild variant={row.action === "learn" ? "default" : "secondary"} size="sm" className="pointer-coarse:h-11">
          <Link to={conceptActionPath(base, row.action, row.concept.id)} aria-label={`${label} ${row.concept.title}`}>
            {label}
          </Link>
        </Button>
      </div>
    </div>
  );
}

/** On a phone the whole row is one link to the concept, with the full name and a compact meter and no action button. */
function PhoneRow({ base, row }: { base: string; row: ConceptRow }) {
  return (
    <Link
      to={learnPath(base, row.concept.id)}
      className="flex min-h-11 items-center justify-between gap-3 px-4 py-3 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <span className="min-w-0 space-y-1">
        <span className="block font-medium">{row.concept.title}</span>
        <MasteryMeter compact level={row.mastery.level} of={row.concept.title} />
      </span>
      <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
    </Link>
  );
}
