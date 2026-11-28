import type { EventInput, PackState, StudyEvent } from "@learning-os/learner-model";
import type { Pack } from "@learning-os/schema";
import { ArrowLeft } from "lucide-react";
import { createContext, useContext, useState } from "react";
import { Link, Outlet, useLocation, useParams } from "react-router";
import { ShimmerLines } from "@/components/fx";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { cardsPath, mapPath, packBase, practicePath } from "./lib/paths";
import { usePackById } from "./lib/usePacks";
import { usePackState } from "./lib/usePackState";
import { packKeyFor } from "./lib/store";
import { useStudyDeps, useUid } from "./lib/useStudyDeps";

export interface PackContext {
  pack: Pack;
  /** The course the pack belongs to on this device. */
  courseId: string;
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

/** The unit's tabs (approved design §5): Learn covers the overview and every concept page. */
const tabs = [
  { label: "Learn", to: (b: string) => b, active: (path: string, b: string) => path === b || path.startsWith(`${b}/learn`) },
  { label: "Practice", to: (b: string) => practicePath(b), active: (path: string, b: string) => path.startsWith(`${b}/practice`) },
  { label: "Cards", to: cardsPath, active: (path: string, b: string) => path.startsWith(`${b}/cards`) },
  { label: "Map", to: mapPath, active: (path: string, b: string) => path.startsWith(`${b}/map`) },
] as const;

/** The frame of one unit's study screens: a way back, the unit's title and its tabs, and the pack's learner state for every child. */
export function Component() {
  const { packId = "" } = useParams();
  const { pathname } = useLocation();
  const [tabSlot, setTabSlot] = useState<HTMLElement | null>(null);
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
  const value: PackContext = { pack: found.pack, courseId: found.row.courseId, base, state: study.state, record: study.record, removeCard: study.removeCard, tabSlot };
  return (
    <Ctx.Provider value={value}>
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-3">
          <div className="flex min-w-0 items-center gap-2 text-small">
            <Link to="/study" className="inline-flex shrink-0 items-center gap-1 text-ink-2 hover:text-ink">
              <ArrowLeft aria-hidden="true" className="size-4" strokeWidth={1.75} /> Study
            </Link>
            <span aria-hidden="true" className="text-ink-2">/</span>
            <span className="min-w-0 truncate font-medium text-ink">{found.pack.title}</span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line pb-2">
            <nav aria-label="Unit" className="flex flex-wrap gap-1">
              {tabs.map((t) => {
                const active = t.active(pathname, base);
                return (
                  <Link
                    key={t.label}
                    to={t.to(base)}
                    aria-current={active ? "page" : undefined}
                    className={cn("inline-flex h-8 items-center rounded-[8px] px-3 text-small font-medium", active ? "bg-surface-2 text-ink" : "text-ink-2 hover:bg-surface-2 hover:text-ink")}
                  >
                    {t.label}
                  </Link>
                );
              })}
            </nav>
            <div ref={setTabSlot} className="flex items-center" />
          </div>
        </div>
        <Outlet />
      </div>
    </Ctx.Provider>
  );
}
