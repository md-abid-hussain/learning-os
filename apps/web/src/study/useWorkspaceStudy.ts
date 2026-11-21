import { useEffect, useState } from "react";
import { stateDocId } from "@learning-os/schema";
import { getPackRepository, usePackList } from "@/packs/store";
import { loadStudyState } from "./learner";
import type { TodayInput } from "./today";
import { useStudyDeps } from "./useStudyDeps";

export type WorkspaceStudy = { status: "loading" } | { status: "ready"; inputs: TodayInput[] } | { status: "error" };

/**
 * Every pack on this device in a workspace, each with its learner state from the local log. Today reads this to build the plan.
 * It reads local storage only, so it works with the network off.
 */
export function useWorkspaceStudy(workspace: { id: string; type: string }): WorkspaceStudy {
  const { load } = usePackList(workspace);
  const deps = useStudyDeps();
  const [result, setResult] = useState<{ key: string; study: WorkspaceStudy }>({ key: "", study: { status: "loading" } });
  const packKey = load.status === "ready" ? load.value.map((p) => `${p.packId}@${p.version}`).join(",") : "";
  const key = `${workspace.id}|${packKey}|${load.status}`;

  useEffect(() => {
    if (load.status === "loading") return;
    if (load.status === "error") {
      setResult({ key, study: { status: "error" } });
      return;
    }
    let live = true;
    const repo = getPackRepository();
    Promise.all(
      load.value.map(async (summary) => {
        const stored = await repo.get(workspace.id, summary.packId, summary.version);
        if (!stored) return null;
        const state = await loadStudyState(stateDocId(workspace.id, summary.packId), deps);
        return { workspaceId: workspace.id, pack: stored.pack, state } satisfies TodayInput;
      }),
    ).then(
      (all) => live && setResult({ key, study: { status: "ready", inputs: all.filter((x): x is TodayInput => x !== null) } }),
      () => live && setResult({ key, study: { status: "error" } }),
    );
    return () => {
      live = false;
    };
    // `load.value` changes identity every read; `key` says when the packs really changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, deps, workspace.id]);

  return result.key === key ? result.study : { status: "loading" };
}
