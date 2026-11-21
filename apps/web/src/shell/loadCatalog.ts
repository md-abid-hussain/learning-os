import { stateDocId } from "@learning-os/schema";
import { getPackRepository } from "@/packs/store";
import { loadStudyState, type StudyDeps } from "@/study/learner";
import { buildCatalog, type CatalogPack } from "./intents";

/**
 * The packs on this device in a workspace with the learner's state, for the palette to resolve "quiz me on photosynthesis" against.
 * Read only when a request needs it, from local storage, so it works with the network off.
 */
export async function loadCatalog(workspaceId: string, deps: StudyDeps, now = Date.now()): Promise<CatalogPack[]> {
  const repo = getPackRepository();
  const summaries = await repo.list(workspaceId);
  const inputs = await Promise.all(
    summaries.map(async (summary) => {
      const stored = await repo.get(workspaceId, summary.packId, summary.version);
      if (!stored) return null;
      return { workspaceId, pack: stored.pack, state: await loadStudyState(stateDocId(workspaceId, summary.packId), deps) };
    }),
  );
  return buildCatalog(
    inputs.filter((input): input is NonNullable<typeof input> => input !== null),
    now,
  );
}
