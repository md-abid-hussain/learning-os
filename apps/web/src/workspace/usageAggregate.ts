import { collection, getDocsFromServer, type Firestore } from "firebase/firestore";

/*
 * Workspace usage for owners and admins: where the AI work behind study steps ran, added up from the progress summaries
 * learners' devices already sync (`workspaces/{wid}/progress/{uid_pid}`, counts `aiOnDevice` and `aiInCloud`). Nothing
 * new is written or read beyond what staff may already read. Relative imports only, so the emulator tests can load this file.
 */

export interface WorkspaceProgressRow {
  uid: string;
  packId: string;
  aiOnDevice: number;
  aiInCloud: number;
}

const count = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0);

/** Every learner's summary in the workspace, reduced to the two counters (admins only; a failed read throws). */
export async function loadWorkspaceAiCounts(db: Firestore, workspaceId: string): Promise<WorkspaceProgressRow[]> {
  const snap = await getDocsFromServer(collection(db, "workspaces", workspaceId, "progress"));
  return snap.docs.map((d) => {
    const counts = (d.get("counts") as Record<string, unknown> | undefined) ?? {};
    return { uid: String(d.get("uid")), packId: String(d.get("packId")), aiOnDevice: count(counts.aiOnDevice), aiInCloud: count(counts.aiInCloud) };
  });
}

export interface Share {
  onDevice: number;
  inCloud: number;
  /** 0 to 1; null before any AI-assisted step. */
  share: number | null;
}

const share = (onDevice: number, inCloud: number): Share => ({ onDevice, inCloud, share: onDevice + inCloud > 0 ? onDevice / (onDevice + inCloud) : null });

export interface WorkspaceUsage extends Share {
  learners: { uid: string; name: string; steps: Share }[];
  packs: { packId: string; steps: Share }[];
}

/** Add the summaries up for the whole workspace, by learner (named from `names`; ones who left show as "Former member") and by pack. Pure. */
export function aggregateWorkspaceUsage(rows: WorkspaceProgressRow[], names: Map<string, string>): WorkspaceUsage {
  const byLearner = new Map<string, [number, number]>();
  const byPack = new Map<string, [number, number]>();
  let onDevice = 0;
  let inCloud = 0;
  for (const row of rows) {
    onDevice += row.aiOnDevice;
    inCloud += row.aiInCloud;
    for (const [map, key] of [[byLearner, row.uid], [byPack, row.packId]] as const) {
      const sum = map.get(key) ?? [0, 0];
      map.set(key, [sum[0] + row.aiOnDevice, sum[1] + row.aiInCloud]);
    }
  }
  const order = (a: { steps: Share }, b: { steps: Share }) => b.steps.onDevice + b.steps.inCloud - (a.steps.onDevice + a.steps.inCloud);
  return {
    ...share(onDevice, inCloud),
    learners: [...byLearner]
      .map(([uid, [d, c]]) => ({ uid, name: names.get(uid) ?? "Former member", steps: share(d, c) }))
      .filter((l) => l.steps.onDevice + l.steps.inCloud > 0)
      .sort((a, b) => order(a, b) || a.name.localeCompare(b.name)),
    packs: [...byPack]
      .map(([packId, [d, c]]) => ({ packId, steps: share(d, c) }))
      .filter((p) => p.steps.onDevice + p.steps.inCloud > 0)
      .sort((a, b) => order(a, b) || a.packId.localeCompare(b.packId)),
  };
}
