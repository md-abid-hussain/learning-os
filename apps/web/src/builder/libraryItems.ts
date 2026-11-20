import type { BuilderJob } from "@/ai/buildStore";
import type { PackSummary } from "@/packs/repository";

export type LibraryTab = "all" | "drafts" | "published";

/** One card in the Library: a pack on this device, a build in progress, or a saved New pack form. */
export type LibraryItem =
  | { kind: "pack"; id: string; title: string; level: string; concepts: number; questions: number; state: "draft" | "published" | "sample"; version: number }
  | { kind: "building"; id: string; title: string; level: string; status: "running" | "paused" | "failed" }
  | { kind: "form"; id: string; title: string; level: string };

export const TAB_LABEL: Record<LibraryTab, string> = { all: "All", drafts: "Drafts", published: "Published" };

/**
 * What the Library lists. A teacher sees packs, builds and saved forms; a learner sees only what was published (or the
 * sample, or their own notes in a Personal workspace, where every pack is theirs). A build whose pack is already saved is
 * shown as the pack.
 */
export function libraryItems(args: {
  packs: readonly PackSummary[];
  jobs: readonly BuilderJob[];
  builds: ReadonlyMap<string, "running" | "paused" | "failed" | "complete" | "complete-with-flags">;
  teacher: boolean;
  personal: boolean;
}): LibraryItem[] {
  const { packs, jobs, builds, teacher, personal } = args;
  const items: LibraryItem[] = [];
  const have = new Set(packs.map((p) => p.packId));
  for (const p of packs) {
    const state = p.origin === "sample" ? "sample" : p.origin === "cloud" ? "published" : "draft";
    // A learner in a shared workspace never sees a teacher's draft. Their own Personal notes are theirs to see.
    if (state === "draft" && !teacher && !personal) continue;
    items.push({ kind: "pack", id: p.packId, title: p.title, level: p.level, concepts: p.conceptCount, questions: p.questionCount, state, version: p.version });
  }
  if (teacher || personal) {
    for (const job of jobs) {
      if (have.has(job.id)) continue;
      if (job.kind === "draft") items.push({ kind: "form", id: job.id, title: job.title, level: job.level });
      else {
        const status = builds.get(job.id);
        if (status === "complete" || status === "complete-with-flags") continue;
        items.push({ kind: "building", id: job.id, title: job.title, level: job.level, status: status === "failed" ? "failed" : status === "paused" ? "paused" : "running" });
      }
    }
  }
  return items;
}

export const inTab = (item: LibraryItem, tab: LibraryTab): boolean =>
  tab === "all" ? true : tab === "drafts" ? item.kind !== "pack" || item.state === "draft" : item.kind === "pack" && (item.state === "published" || item.state === "sample");

export const matches = (item: LibraryItem, query: string): boolean => item.title.toLowerCase().includes(query.trim().toLowerCase());
