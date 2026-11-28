import type { EventInput, PackState, StudyEvent } from "@learning-os/learner-model";
import type { Pack } from "@learning-os/schema";
import { ArrowLeft } from "lucide-react";
import { createContext, useContext } from "react";
import { Link, NavLink, Outlet, useParams } from "react-router";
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

const tabs = [
  { label: "Overview", to: (b: string) => b, end: true },
  { label: "Cards", to: cardsPath },
  { label: "Map", to: mapPath },
  { label: "Practice", to: (b: string) => practicePath(b) },
] as const;

/** The frame of one unit's study screens: a way back, the unit's title and its tabs, and the pack's learner state for every child. */
export function Component() {
  const { packId = "" } = useParams();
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
        <h1 className="text-h2 font-semibold">{found === null ? "That unit is not on this device" : "Could not read your study history"}</h1>
        <p className="text-ink-2">{found === null ? "It may have been removed, or it was never built here." : "Your history on this device could not be opened. Reload the page to try again."}</p>
        <Button asChild>
          <Link to="/study">Back to Study</Link>
        </Button>
      </div>
    );
  }

  const base = packBase(found.pack.id);
  const value: PackContext = { pack: found.pack, courseId: found.row.courseId, base, state: study.state, record: study.record, removeCard: study.removeCard };
  return (
    <Ctx.Provider value={value}>
      <div className="flex flex-col gap-6">
        <div className="touch-44 flex flex-wrap items-center gap-x-6 gap-y-3">
          <Link to="/study" className="inline-flex min-h-10 items-center gap-1.5 text-small text-ink-2 hover:text-ink [@media(pointer:coarse)]:min-h-11">
            <ArrowLeft aria-hidden="true" className="size-4" /> Study
          </Link>
          <span className="text-small font-medium">{found.pack.title}</span>
          <nav aria-label="Unit" className="touch-44 flex flex-wrap gap-1 sm:ml-auto">
            {tabs.map((t) => (
              <NavLink
                key={t.label}
                to={t.to(base)}
                end={"end" in t ? t.end : false}
                className={({ isActive }) =>
                  cn("inline-flex h-10 items-center rounded-full px-4 [@media(pointer:coarse)]:h-11 text-small font-medium transition-colors", isActive ? "bg-ink text-paper" : "text-ink-2 hover:bg-surface-2 hover:text-ink")
                }
              >
                {t.label}
              </NavLink>
            ))}
          </nav>
        </div>
        <Outlet />
      </div>
    </Ctx.Provider>
  );
}
