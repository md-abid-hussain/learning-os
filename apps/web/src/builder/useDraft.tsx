import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { buildReport, type Flag } from "@learning-os/pack-builder";
import { PackSchema, type Pack } from "@learning-os/schema";
import { indexedDbCheckpointStore } from "@/ai/buildStore";
import { getPackRepository, notifyPacksChanged } from "@/packs/store";
import type { PackRepository, StoredPack } from "@/packs/repository";
import { computeChecks, type Check } from "./checks";

/** What the teacher has done to the draft, kept on this device beside it: concepts edited and checks settled. */
interface ReviewMarks {
  edited: string[];
  resolved: string[];
}
const marksKey = (workspaceId: string, packId: string, version: number) => `learning-os:review:${workspaceId}:${packId}:${version}`;

function readMarks(key: string): ReviewMarks {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) ?? "null") as Partial<ReviewMarks> | null;
    return { edited: Array.isArray(parsed?.edited) ? parsed.edited : [], resolved: Array.isArray(parsed?.resolved) ? parsed.resolved : [] };
  } catch {
    return { edited: [], resolved: [] };
  }
}
function writeMarks(key: string, marks: ReviewMarks) {
  try {
    localStorage.setItem(key, JSON.stringify(marks));
  } catch {
    // A full or blocked store only means the marks are not kept; the draft itself is saved separately.
  }
}

export type EditResult = { ok: true } | { ok: false; message: string };

export interface Draft {
  workspaceId: string;
  packId: string;
  pack: Pack;
  version: number;
  /** A published version can never be edited; "Edit as version N" starts the next draft. */
  readOnly: boolean;
  /** Where this copy came from: the bundled sample, a download or publish, or a local draft. */
  origin: StoredPack["origin"];
  flags: readonly Flag[];
  checks: readonly Check[];
  edited: ReadonlySet<string>;
  resolved: ReadonlySet<string>;
  /** Change the draft. It is checked against `PackSchema` first; a change that would break the pack is refused and nothing is saved. */
  edit(change: (pack: Pack) => Pack, conceptId?: string): EditResult;
  resolve(checkId: string): void;
  unresolve(checkId: string): void;
  /** Settled: the teacher looked at the concept and is done with it. */
  markReviewed(conceptId: string): void;
  editAsNextVersion(): Promise<void>;
  /** The latest saved state of the draft and flags, loaded again (after a version change). */
  reload(): void;
}

const DraftContext = createContext<Draft | null>(null);
export const useDraft = (): Draft => {
  const value = useContext(DraftContext);
  if (!value) throw new Error("useDraft must be used inside the review screens");
  return value;
};

type Load = { status: "loading" } | { status: "missing" } | { status: "ready"; stored: StoredPack; flags: Flag[] };

/** One draft pack, held in memory, validated on every change, and saved to the local cache as it changes. */
export function DraftProvider({ workspaceId, packId, repo, children, fallback }: { workspaceId: string; packId: string; repo?: PackRepository; children: (draft: Draft) => ReactNode; fallback: (state: "loading" | "missing") => ReactNode }) {
  const repository = repo ?? getPackRepository();
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const stored = await repository.get(workspaceId, packId);
      if (!alive) return;
      if (!stored) return setLoad({ status: "missing" });
      // The build's own flags (a numeric key that did not match, a diagram that failed) are in its checkpoint, if there is one.
      const state = await indexedDbCheckpointStore.load(packId).catch(() => undefined);
      if (alive) setLoad({ status: "ready", stored, flags: state ? [...buildReport(state).flags] : [] });
    })().catch(() => alive && setLoad({ status: "missing" }));
    return () => {
      alive = false;
    };
  }, [repository, workspaceId, packId, tick]);

  if (load.status !== "ready") return <>{fallback(load.status)}</>;
  return (
    <Ready key={`${load.stored.version}:${tick}`} workspaceId={workspaceId} packId={packId} repository={repository} stored={load.stored} flags={load.flags} reload={() => setTick((n) => n + 1)}>
      {children}
    </Ready>
  );
}

function Ready({ workspaceId, packId, repository, stored, flags, reload, children }: { workspaceId: string; packId: string; repository: PackRepository; stored: StoredPack; flags: Flag[]; reload(): void; children: (draft: Draft) => ReactNode }) {
  const [pack, setPack] = useState(stored.pack);
  const key = marksKey(workspaceId, packId, stored.version);
  const [marks, setMarks] = useState<ReviewMarks>(() => readMarks(key));
  const readOnly = stored.origin === "cloud" || stored.origin === "sample";
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const latest = useRef(pack);

  const saveMarks = useCallback(
    (next: ReviewMarks) => {
      setMarks(next);
      writeMarks(key, next);
    },
    [key],
  );

  const edit = useCallback(
    (change: (pack: Pack) => Pack, conceptId?: string): EditResult => {
      if (readOnly) return { ok: false, message: "A published version can't be edited. Start the next version to change it." };
      const parsed = PackSchema.safeParse(change(latest.current));
      if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "That change doesn't fit the pack." };
      latest.current = parsed.data;
      setPack(parsed.data);
      // Saves go one after another and write the newest state, so a slow save never overwrites a later one.
      saving.current = saving.current.then(() => repository.save(workspaceId, latest.current, { version: stored.version, origin: "local" })).then(notifyPacksChanged, () => undefined);
      if (conceptId) setMarks((current) => {
        const next = current.edited.includes(conceptId) ? current : { ...current, edited: [...current.edited, conceptId] };
        writeMarks(key, next);
        return next;
      });
      return { ok: true };
    },
    [readOnly, repository, workspaceId, stored.version, key],
  );

  const draft = useMemo<Draft>(() => {
    const resolved = new Set(marks.resolved);
    return {
      workspaceId,
      packId,
      pack,
      version: stored.version,
      readOnly,
      origin: stored.origin,
      flags,
      checks: computeChecks(pack, flags, resolved),
      edited: new Set(marks.edited),
      resolved,
      edit,
      resolve: (id) => saveMarks({ ...marks, resolved: marks.resolved.includes(id) ? marks.resolved : [...marks.resolved, id] }),
      unresolve: (id) => saveMarks({ ...marks, resolved: marks.resolved.filter((r) => r !== id) }),
      markReviewed: (id) => saveMarks({ ...marks, edited: marks.edited.filter((e) => e !== id) }),
      editAsNextVersion: async () => {
        // The published version stays as it is; the next one starts as a copy, with the same concept and question ids.
        await repository.save(workspaceId, stored.pack, { version: stored.version + 1, origin: "local" });
        notifyPacksChanged();
        reload();
      },
      reload,
    };
  }, [workspaceId, packId, pack, stored, readOnly, flags, marks, edit, saveMarks, repository, reload]);

  return <DraftContext value={draft}>{children(draft)}</DraftContext>;
}
