import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import { ArrowLeft, ChevronRight, X } from "lucide-react";
import { LEVEL_NAMES, type MasteryLevel } from "@learning-os/learner-model";
import { Markdown } from "@/components/Markdown";
import { MasteryMeter } from "@/components/study/MasteryMeter";
import { PackBar } from "@/components/study/PackNav";
import { Segmented } from "@/components/study/Segmented";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useViewport } from "@/lib/platform";
import { cn } from "@/lib/utils";
import { useTitle } from "@/lib/useTitle";
import { citationsFor, lastPractisedNote, layoutMap, links, NODE_H, NODE_W, prerequisiteOrder, depths, wrapTitle, type MapNode } from "@/study/conceptMap";
import { conceptRows, type ConceptRow } from "@/study/overview";
import { learnPath, practicePath, teachBackPath } from "@/study/paths";
import { Page } from "../Page";
import { usePack } from "./PackLayout";

type View = "map" | "list";
const VIEWS: readonly { value: View; label: string }[] = [
  { value: "map", label: "Map" },
  { value: "list", label: "List" },
];

const FILL: Record<MasteryLevel, string> = { 0: "fill-mastery-0", 1: "fill-mastery-1", 2: "fill-mastery-2", 3: "fill-mastery-3", 4: "fill-mastery-4" };
const INK: Record<MasteryLevel, string> = { 0: "fill-mastery-0-ink", 1: "fill-mastery-1-ink", 2: "fill-mastery-2-ink", 3: "fill-mastery-3-ink", 4: "fill-mastery-4-ink" };
const SWATCH: Record<MasteryLevel, string> = { 0: "bg-mastery-0 text-mastery-0-ink", 1: "bg-mastery-1 text-mastery-1-ink", 2: "bg-mastery-2 text-mastery-2-ink", 3: "bg-mastery-3 text-mastery-3-ink", 4: "bg-mastery-4 text-mastery-4-ink" };
const LEVELS = [0, 1, 2, 3, 4] as const satisfies readonly MasteryLevel[];

/**
 * The concept map (S5.5): the pack's concepts joined by prerequisite links and shaded by the learner's mastery, so they can see
 * what builds on what and jump to Learn, Practise or Teach it back. A list view is the phone's default and a text version of the
 * map. No AI runs here, and everything it shows comes from the pack and the local study log, so it works with the network off.
 */
export function ConceptMap() {
  const { pack, state, base } = usePack();
  const viewport = useViewport();
  const phone = viewport === "phone";
  useTitle(`Map · ${pack.title}`);

  const [view, setView] = useState<View>(phone ? "list" : "map");
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const selectedId = params.get("concept");

  const now = useMemo(() => Date.now(), [state]);
  const rows = useMemo(() => conceptRows(pack, state, now), [pack, state, now]);
  const selected = rows.find((row) => row.concept.id === selectedId) ?? null;
  const panelRef = useRef<HTMLHeadingElement>(null);

  // Choosing a concept adds one history entry, so Back closes the panel; choosing another from inside the panel replaces it.
  const choose = (id: string) => {
    const search = new URLSearchParams(location.search);
    search.set("concept", id);
    const inside = !!selected;
    navigate({ pathname: location.pathname, search: search.toString() }, { replace: inside, state: { ...(location.state as object | null), mapPanel: true } });
  };
  const close = () => {
    if ((location.state as { mapPanel?: boolean } | null)?.mapPanel) navigate(-1);
    else {
      const search = new URLSearchParams(location.search);
      search.delete("concept");
      navigate({ pathname: location.pathname, search: search.toString() }, { replace: true });
    }
  };

  // The panel beside the map (desktop) takes focus when it opens or changes concept; the sheet does its own.
  useEffect(() => {
    if (selected && viewport === "desktop") panelRef.current?.focus();
  }, [selected?.concept.id, viewport]); // eslint-disable-line react-hooks/exhaustive-deps

  // Escape closes the side panel on desktop and puts focus back on the node or row that opened it.
  const lastOpener = useRef<string | null>(null);
  useEffect(() => {
    if (selected) {
      lastOpener.current = selected.concept.id;
      return;
    }
    const id = lastOpener.current;
    lastOpener.current = null;
    if (id) setTimeout(() => document.querySelector<HTMLElement>(`[data-concept="${CSS.escape(id)}"]`)?.focus(), 0);
  }, [selected]);

  const sidePanel = viewport === "desktop";
  const secure = rows.filter((row) => row.mastery.level >= 3).length;

  return (
    <Page width="wide">
      {phone ? (
        <Link to={base} className="inline-flex min-h-11 items-center gap-1.5 text-body text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
          <ArrowLeft aria-hidden className="size-4" />
          {pack.title}
        </Link>
      ) : (
        <PackBar />
      )}

      <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <div className="min-w-0 space-y-1">
          <p className="text-caption font-medium uppercase tracking-wide text-muted-foreground">{pack.title}</p>
          <h1 tabIndex={-1} className="font-display text-title-l font-semibold outline-none">
            Map
          </h1>
          <p className="text-body text-muted-foreground">
            {rows.length} {rows.length === 1 ? "concept" : "concepts"} · {secure} secure
          </p>
        </div>
        <Segmented label="Show as" value={view} onValueChange={(next: View) => setView(next)} options={VIEWS} />
      </header>

      <Legend />

      <div className={cn("grid gap-4", sidePanel && selected && "grid-cols-[minmax(0,1fr)_320px]")}>
        {view === "map" ? (
          <MapCard rows={rows} packTitle={pack.title} selectedId={selected?.concept.id ?? null} onChoose={choose} />
        ) : (
          <ConceptList rows={rows} selectedId={selected?.concept.id ?? null} onChoose={choose} />
        )}
        {sidePanel && selected && <ConceptPanel key={selected.concept.id} row={selected} rows={rows} now={now} base={base} headingRef={panelRef} onClose={close} onChoose={choose} />}
      </div>

      {!sidePanel && (
        <Sheet open={!!selected} onOpenChange={(next) => !next && close()}>
          <SheetContent side={phone ? "bottom" : "right"} showCloseButton={false} className={cn("overflow-y-auto p-4", phone ? "max-h-[85dvh]" : "w-[min(100%,380px)]")} aria-describedby={undefined}>
            {selected && <ConceptPanel key={selected.concept.id} row={selected} rows={rows} now={now} base={base} onClose={close} onChoose={choose} inSheet />}
          </SheetContent>
        </Sheet>
      )}
    </Page>
  );
}

function Legend() {
  return (
    <div className="space-y-2">
      <ul className="flex flex-wrap gap-x-4 gap-y-2" aria-label="Mastery levels">
        {LEVELS.map((level) => (
          <li key={level} className="flex items-center gap-2 text-caption">
            <span className={cn("inline-flex size-6 items-center justify-center rounded border border-border text-caption font-medium tabular-nums forced-colors:border-[CanvasText]", SWATCH[level])}>{level}</span>
            {LEVEL_NAMES[level]}
          </li>
        ))}
      </ul>
      <p className="text-caption text-muted-foreground">Lines join a concept to what it builds on</p>
    </div>
  );
}

function MapCard({ rows, packTitle, selectedId, onChoose }: { rows: ConceptRow[]; packTitle: string; selectedId: string | null; onChoose(id: string): void }) {
  const layout = useMemo(() => layoutMap(rows), [rows]);
  const related = useMemo(() => {
    if (!selectedId) return new Set<string>();
    return new Set(layout.edges.filter((e) => e.from === selectedId || e.to === selectedId).map((e) => `${e.from}>${e.to}`));
  }, [layout, selectedId]);
  const label = `Concept map of ${packTitle}: ${rows.length} ${rows.length === 1 ? "concept" : "concepts"} joined by prerequisite links, shaded by mastery. Use Show as list for a text version.`;

  // Arrow keys move between nodes: left and right between columns, up and down inside one.
  const onKey = (event: React.KeyboardEvent<SVGSVGElement>) => {
    const current = (event.target as Element).closest<SVGGElement>("[data-concept]");
    const node = layout.nodes.find((n) => n.id === current?.dataset.concept);
    if (!node) return;
    const pick = (candidates: MapNode[]) => candidates.sort((a, b) => Math.abs(a.y - node.y) - Math.abs(b.y - node.y))[0];
    const next =
      event.key === "ArrowRight" ? pick(layout.nodes.filter((n) => n.depth === node.depth + 1)) :
      event.key === "ArrowLeft" ? pick(layout.nodes.filter((n) => n.depth === node.depth - 1)) :
      event.key === "ArrowDown" ? layout.nodes.filter((n) => n.depth === node.depth && n.y > node.y).sort((a, b) => a.y - b.y)[0] :
      event.key === "ArrowUp" ? layout.nodes.filter((n) => n.depth === node.depth && n.y < node.y).sort((a, b) => b.y - a.y)[0] : undefined;
    if (!next) return;
    event.preventDefault();
    event.currentTarget.querySelector<SVGGElement>(`[data-concept="${CSS.escape(next.id)}"]`)?.focus();
  };

  return (
    <section aria-label="Concept map" className="min-w-0 overflow-x-auto rounded-lg border bg-card p-3">
      {/* The map is a labelled group of focusable nodes (not role=img, which would hide them): Tab enters, arrow keys move, Enter opens. */}
      <svg
        role="group"
        aria-label={label}
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        width={layout.width}
        height={layout.height}
        style={{ width: "100%", minWidth: Math.min(layout.width, 720), maxWidth: layout.width, height: "auto" }}
        className="mx-auto block"
        onKeyDown={onKey}
      >
        <g aria-hidden fill="none" className="stroke-muted-foreground/60 forced-colors:stroke-[CanvasText]" strokeWidth={1.5}>
          {layout.edges.map((edge) => (
            <path key={`${edge.from}>${edge.to}`} d={edge.d} className={related.has(`${edge.from}>${edge.to}`) ? "stroke-foreground" : undefined} strokeWidth={related.has(`${edge.from}>${edge.to}`) ? 2.5 : 1.5} />
          ))}
        </g>
        {layout.nodes.map((node) => {
          const lines = wrapTitle(node.title);
          const on = node.id === selectedId;
          const name = `${node.title}, mastery ${node.level} of 4: ${LEVEL_NAMES[node.level]}`;
          return (
            <g
              key={node.id}
              data-concept={node.id}
              role="button"
              tabIndex={0}
              aria-label={name}
              aria-pressed={on}
              onClick={() => onChoose(node.id)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onChoose(node.id);
                }
              }}
              className="cursor-pointer outline-none [&:focus-visible>rect]:stroke-ring [&:focus-visible>rect]:stroke-[3px]"
            >
              <title>{name}</title>
              <rect
                x={node.x}
                y={node.y}
                width={NODE_W}
                height={NODE_H}
                rx={8}
                className={cn(FILL[node.level], on ? "stroke-ring" : "stroke-border", "forced-colors:stroke-[CanvasText]")}
                strokeWidth={on ? 3 : 1}
              />
              <text aria-hidden className={cn(INK[node.level], "text-[12px] font-medium")} fontSize={12}>
                {lines.map((line, i) => (
                  <tspan key={i} x={node.x + 10} y={node.y + (lines.length === 1 ? NODE_H / 2 + 4 : 18 + i * 14)}>
                    {line}
                  </tspan>
                ))}
              </text>
              <text aria-hidden x={node.x + NODE_W - 12} y={node.y + NODE_H / 2 + 5} textAnchor="end" fontSize={14} fontWeight={600} className={INK[node.level]}>
                {node.level}
              </text>
            </g>
          );
        })}
      </svg>
    </section>
  );
}

function ConceptList({ rows, selectedId, onChoose }: { rows: ConceptRow[]; selectedId: string | null; onChoose(id: string): void }) {
  const concepts = useMemo(() => rows.map((r) => r.concept), [rows]);
  const depth = useMemo(() => depths(concepts), [concepts]);
  const byId = useMemo(() => new Map(rows.map((r) => [r.concept.id, r])), [rows]);
  const ordered = useMemo(() => prerequisiteOrder(concepts).map((c) => byId.get(c.id)!), [concepts, byId]);
  return (
    <ul aria-label="Concepts in the order to learn them" className="min-w-0 divide-y rounded-lg border bg-card">
      {ordered.map((row) => {
        const level = row.mastery.level;
        const on = row.concept.id === selectedId;
        return (
          <li key={row.concept.id}>
            <button
              type="button"
              data-concept={row.concept.id}
              aria-pressed={on}
              aria-label={`${row.concept.title}, mastery ${level} of 4: ${LEVEL_NAMES[level]}`}
              onClick={() => onChoose(row.concept.id)}
              style={{ paddingLeft: 16 + Math.min(depth.get(row.concept.id) ?? 0, 6) * 16 }}
              className={cn(
                "flex min-h-11 w-full items-center gap-3 py-3 pr-4 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring forced-colors:focus-visible:outline forced-colors:focus-visible:outline-2",
                on && "bg-muted",
              )}
            >
              <span aria-hidden className={cn("inline-flex size-7 shrink-0 items-center justify-center rounded border border-border text-caption font-medium tabular-nums forced-colors:border-[CanvasText]", SWATCH[level])}>
                {level}
              </span>
              <span aria-hidden className="min-w-0 flex-1 break-words font-medium">
                {row.concept.title}
              </span>
              <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

interface PanelProps {
  row: ConceptRow;
  rows: ConceptRow[];
  now: number;
  base: string;
  headingRef?: React.RefObject<HTMLHeadingElement | null>;
  onClose(): void;
  onChoose(id: string): void;
  inSheet?: boolean;
}

/** The selected concept: its mastery, summary, what it builds on and leads to, where the pack cites it from, and where to go next. */
function ConceptPanel({ row, rows, now, base, headingRef, onClose, onChoose, inSheet }: PanelProps) {
  const { pack } = usePack();
  const { concept, mastery } = row;
  const { buildsOn, leadsTo } = links(rows.map((r) => r.concept), concept.id);
  const citations = citationsFor(pack, concept);
  const levelOf = (id: string) => rows.find((r) => r.concept.id === id)!.mastery.level;

  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        {inSheet ? (
          <SheetHeader className="p-0">
            <SheetTitle tabIndex={-1} className="font-display text-title-s font-semibold outline-none">
              {concept.title}
            </SheetTitle>
            <SheetDescription className="sr-only">Mastery, links and next steps for this concept.</SheetDescription>
          </SheetHeader>
        ) : (
          <h2 ref={headingRef} tabIndex={-1} className="font-display text-title-s font-semibold outline-none">
            {concept.title}
          </h2>
        )}
        <Button type="button" size="sm" variant="ghost" onClick={onClose} aria-label="Close" className="shrink-0 pointer-coarse:h-11 pointer-coarse:min-w-11">
          <X aria-hidden />
          Close
        </Button>
      </div>

      <MasteryMeter level={mastery.level} note={lastPractisedNote(mastery.evidence.lastSeen, now)} of={concept.title} />

      <div className="text-body text-muted-foreground">
        <Markdown inline>{concept.summary}</Markdown>
      </div>

      <ChipGroup label="Builds on" empty="Nothing. It's a starting point." items={buildsOn.map((c) => ({ id: c.id, title: c.title, level: levelOf(c.id) }))} onChoose={onChoose} />
      <ChipGroup label="Leads to" empty="Nothing yet. It's an end point." items={leadsTo.map((c) => ({ id: c.id, title: c.title, level: levelOf(c.id) }))} onChoose={onChoose} />

      {citations.length > 0 && (
        <div className="space-y-1.5">
          <h3 className="text-caption font-medium uppercase tracking-wide text-muted-foreground">From your material</h3>
          <ul className="flex flex-wrap gap-2">
            {citations.map((c) => (
              <li key={c.label} aria-label={c.name} className="rounded-full border bg-primary-soft px-2.5 py-1 text-caption forced-colors:border-[CanvasText]">
                <span aria-hidden>{c.label}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <Button asChild size="sm" className="pointer-coarse:h-11">
          <Link to={learnPath(base, concept.id)}>Learn</Link>
        </Button>
        <Button asChild size="sm" variant="secondary" className="pointer-coarse:h-11">
          <Link to={practicePath(base, concept.id)}>Practise</Link>
        </Button>
        <Button asChild size="sm" variant="ghost" className="pointer-coarse:h-11">
          <Link to={teachBackPath(base, concept.id)}>Teach it back</Link>
        </Button>
      </div>
    </>
  );

  if (inSheet) return <div className="space-y-4">{body}</div>;
  return (
    <aside aria-label={concept.title} className="min-w-0 space-y-4 self-start rounded-lg border bg-card p-4" onKeyDown={(event) => event.key === "Escape" && onClose()}>
      {body}
    </aside>
  );
}

function ChipGroup({ label, empty, items, onChoose }: { label: string; empty: string; items: { id: string; title: string; level: MasteryLevel }[]; onChoose(id: string): void }) {
  return (
    <div className="space-y-1.5">
      <h3 className="text-caption font-medium uppercase tracking-wide text-muted-foreground">{label}</h3>
      {items.length === 0 ? (
        <p className="text-caption text-muted-foreground">{empty}</p>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {items.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => onChoose(item.id)}
                aria-label={`${item.title}, mastery ${item.level} of 4`}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-full border bg-background px-3 py-1 text-caption outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11 forced-colors:border-[CanvasText]"
              >
                <span aria-hidden className="tabular-nums text-muted-foreground">
                  {item.level}
                </span>
                <span aria-hidden>{item.title}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
