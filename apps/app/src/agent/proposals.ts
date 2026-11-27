import type { AgentRef, Proposal } from "@learning-os/schema";
import { db } from "@/data/db";
import { saveNote } from "@/data/notes";
import { startUnitBuild } from "@/features/course/lib/unitActions";
import { addSearch, addUrl } from "@/features/library/lib/sources";
import { courseDraftRoute, saveCourseDraft } from "./courseDraft";

/** What approving a card did, for the card's own line ("Added to your library") and where to go next, if anywhere. */
export interface Approved {
  done: string;
  navigate?: string;
}

/** Turn [W2] marks in a drafted note into Markdown links, and drop [P#] marks (a note stands on its own). */
export function noteMarkdown(markdown: string, refs: readonly AgentRef[]): string {
  const byLabel = new Map(refs.map((r) => [r.label, r]));
  const body = markdown.replace(/\s?\[([PW]\d+)\]/g, (_m, label: string) => {
    const ref = byLabel.get(label);
    return ref?.url ? ` ([${ref.title.replace(/[[\]]/g, "")}](${ref.url}))` : "";
  });
  const sources = refs.filter((r) => r.url && markdown.includes(`[${r.label}]`));
  return sources.length ? `${body.trim()}\n\nSources: ${sources.map((r) => `[${r.title.replace(/[[\]]/g, "")}](${r.url})`).join(", ")}` : body.trim();
}

/**
 * Do what a card proposed, after the learner approved it (or approved their edited version). Notes are written only to the
 * learner's personal database (claim `notes-private`); sources go through the usual import jobs; a course draft opens in New
 * course for review; builds are queued like Build on the course page.
 */
export async function approveProposal(proposal: Proposal, refs: readonly AgentRef[], courseId?: string | null): Promise<Approved> {
  switch (proposal.kind) {
    case "source": {
      if (proposal.url) await addUrl(proposal.url, courseId ?? undefined, proposal.title);
      else if (proposal.query) await addSearch(proposal.query, courseId ?? undefined);
      else throw new Error("Nothing to add.");
      return { done: "Adding to your library" };
    }
    case "note": {
      const course = proposal.courseId ? await db.courses.get(proposal.courseId) : undefined;
      await saveNote({ source: "typed", text: `## ${proposal.title}\n\n${noteMarkdown(proposal.markdown, refs)}`.slice(0, 20_000), ...(course ? { courseId: course.id, courseTitle: course.title } : {}) });
      return { done: "Saved to your notes", navigate: undefined };
    }
    case "course": {
      const draft = await saveCourseDraft({
        id: proposal.draftId,
        title: proposal.title,
        goal: proposal.goal,
        level: proposal.level,
        units: proposal.units.map((u) => ({ title: u.title, topics: u.topics, cites: [] })),
        citations: refs.slice(0, 40),
        createdAt: Date.now(),
      });
      return { done: "Opened in New course", navigate: courseDraftRoute(draft.id) };
    }
    case "build": {
      const row = await db.courses.get(proposal.courseId);
      if (!row?.course) throw new Error("That course is no longer on this device.");
      // The card may be approved long after it was made: a unit built or started since then is not built again.
      const units = row.course.units.filter((u) => proposal.unitIds.includes(u.id) && u.status !== "ready" && u.status !== "building" && u.status !== "queued");
      if (units.length === 0) throw new Error("Those units are already built or building.");
      const now = Date.now();
      for (const unit of units) await startUnitBuild(row.id, row.title, unit, now);
      return { done: `Building ${units.length === 1 ? "1 unit" : `${units.length} units`}`, navigate: `/course/${row.id}` };
    }
  }
}
