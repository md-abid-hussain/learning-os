import type { EventInput, PackState, StudyEvent } from "@learning-os/learner-model";
import type { Pack } from "@learning-os/schema";
import { createContext, useContext, useState } from "react";
import { Link, Outlet, useLocation, useParams } from "react-router";
import { ShimmerLines } from "@/components/fx";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "@/data/db";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { continueTarget } from "./lib/overview";
import { cardsPath, learnPath, mapPath, packBase, practicePath } from "./lib/paths";
import { usePackById } from "./lib/usePacks";
import { usePackState } from "./lib/usePackState";
import { packKeyFor } from "./lib/store";
import { useStudyDeps, useUid } from "./lib/useStudyDeps";

export interface PackContext {
  pack: Pack;
  /** The course the pack belongs to on this device. */
  courseId: string;
  /** Its title, shown as the crumb before the unit's title in the top bar. */
  courseTitle?: string;
  /** `/study/<packId>`: the prefix of every link inside this pack. */
  base: string;
  state: PackState;
  /** Write one study event to the local log and fold it into `state`. */
  record: (input: Omit<EventInput, "packId">) => Promise<StudyEvent>;
  /** The right end of the tab row, where a screen can put its own controls (Learn puts ‹ Concept N of M › there). */
  tabSlot: HTMLElement | null;
  /** Remove a question's card (its answers and reviews stay). Resolves with the event written, or null when there was no card. */
  removeCard: (questionId: string) => Promise<StudyEvent | null>;
}

const Ctx = createContext<PackContext | null>(null);

/** The pack being studied, its learner state and the way to record events. Only valid under the pack layout. */
export function usePack(): PackContext {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("usePack must be used inside the pack layout");
  return ctx;
}

/** The unit's tabs (approved design §5): Learn, Practice, Cards and Map. The unit home is the overview and has no tab row; Learn opens where to continue. */
const tabs = [
  { label: "Learn", to: (_b: string, learn: string) => learn, active: (path: string, b: string) => path.startsWith(`${b}/learn`) },
  { label: "Practice", to: (b: string) => practicePath(b), active: (path: string, b: string) => path.startsWith(`${b}/practice`) },
  { label: "Cards", to: (b: string) => cardsPath(b), active: (path: string, b: string) => path.startsWith(`${b}/cards`) },
  { label: "Map", to: (b: string) => mapPath(b), active: (path: string, b: string) => path.startsWith(`${b}/map`) },
] as const;

/** The frame of one unit's study screens: a way back, the unit's title and its tabs, and the pack's learner state for every child. */
export function Component() {
  const { packId = "" } = useParams();
  const { pathname } = useLocation();
  const [tabSlot, setTabSlot] = useState<HTMLElement | null>(null);
  const courseTitle = useLiveQuery(async () => {
    const row = await db.packs.get(packId);
    return row ? ((await db.courses.get(row.courseId))?.title ?? null) : null;
  }, [packId]);
  const found = usePackById(packId);
  const deps = useStudyDeps();
  const uid = useUid();
  const key = packKeyFor(uid, packId);
  const study = usePackState(key, deps);
  // Until sign-in has resolved the person, this screen could only record under a guess: show it once it has.
  const settled = deps.settled !== false;

  if (found === undefined || study.status === "loading" || !settled) {
    return (
      <div className="max-w-[720px] pt-6">
        <ShimmerLines lines={4} />
      </div>
    );
  }
  if (found === null || study.status === "error") {
    return (
      <div className="flex max-w-[720px] flex-col items-start gap-4 pt-6">
        <h1 className="text-h1 font-semibold">{found === null ? "That unit is not on this device" : "Could not read your study history"}</h1>
        <p className="text-ink-2">{found === null ? "It may have been removed, or it was never built here." : "Your history on this device could not be opened. Reload the page to try again."}</p>
        <Button asChild>
          <Link to="/study">Back to Study</Link>
        </Button>
      </div>
    );
  }

  const base = packBase(found.pack.id);
  const home = pathname.replace(/\/+$/, "") === base;
  const learnTo = learnPath(base, continueTarget(found.pack, study.state, Date.now()).conceptId);
  const value: PackContext = { pack: found.pack, courseId: found.row.courseId, courseTitle: courseTitle ?? undefined, base, state: study.state, record: study.record, removeCard: study.removeCard, tabSlot };
  return (
    <Ctx.Provider value={value}>
      <div className="flex flex-col gap-6">
        {!home && (
        <div className="flex flex-wrap items-center gap-x-2 border-b border-line">
          <nav aria-label="Unit" className="flex overflow-x-auto">
            {tabs.map((t) => {
              const active = t.active(pathname, base);
              return (
                <Link
                  key={t.label}
                  to={t.to(base, learnTo)}
                  aria-current={active ? "page" : undefined}
                  className={cn("box-border inline-flex h-11 shrink-0 items-center border-b-2 px-2.5 text-small font-medium", active ? "border-ink text-ink" : "border-transparent text-ink-2 hover:text-ink")}
                >
                  {t.label}
                </Link>
              );
            })}
          </nav>
          <div ref={setTabSlot} className="ml-auto flex flex-wrap items-center gap-2 py-1.5" />
        </div>
        )}
        <Outlet />
      </div>
    </Ctx.Provider>
  );
}
