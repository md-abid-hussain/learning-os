import { useEffect, useState } from "react";
import type { Pack } from "@learning-os/schema";
import { loadStudyState } from "./learner";
import { continueTarget } from "./overview";
import { conceptActionPath, packBase } from "./paths";
import { packKeyFor } from "./store";
import { useStudyDeps, useUid } from "./useStudyDeps";

/**
 * Where "Start" or "Continue" on a unit goes, the same on Home and on the course page: straight to the unit's next step
 * (the first lesson of a fresh unit, the weakest concept after that), never to Today's queue. `null` until the unit's
 * progress has been read, so a button never says "Start" while its target is still the overview.
 */
export function useUnitStart(pack: Pack | null | undefined): { to: string; label: "Start" | "Continue" } | null {
  const deps = useStudyDeps();
  const uid = useUid();
  const [start, setStart] = useState<{ packId: string; to: string; label: "Start" | "Continue" } | null>(null);
  const id = pack?.id;
  useEffect(() => {
    if (!pack) return;
    let live = true;
    void loadStudyState(packKeyFor(uid, pack.id), deps).then((state) => {
      if (!live) return;
      const target = continueTarget(pack, state, Date.now());
      setStart({ packId: pack.id, to: conceptActionPath(packBase(pack.id), target.action, target.conceptId), label: target.fresh === false ? "Continue" : "Start" });
    });
    return () => {
      live = false;
    };
    // The pack object changes identity with every live read; its id is what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, deps, uid]);
  return start && start.packId === id ? start : null;
}
