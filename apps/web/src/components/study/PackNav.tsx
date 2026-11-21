import { useMemo } from "react";
import { Link } from "react-router";
import { usePack } from "@/pages/pack/PackLayout";
import { continueTarget, dueCount } from "@/study/overview";
import { cardsPath, learnPath, listenPath, practicePath } from "@/study/paths";
import { OfflineTick, PackTabs, type PackTab } from "./PackTabs";

/** The pack's route tabs, with the counts the screen specs give them: questions on Practice, cards due on Cards. */
export function usePackTabs(): PackTab[] {
  const { pack, state, base } = usePack();
  return useMemo(() => {
    const now = Date.now();
    const target = continueTarget(pack, state, now);
    const due = dueCount(state, now);
    return [
      { label: "Overview", to: base, match: base, exact: true },
      { label: "Learn", to: learnPath(base, target.conceptId), match: `${base}/learn` },
      { label: "Practice", to: practicePath(base), match: `${base}/practice`, count: String(pack.questions.length) },
      { label: "Cards", to: cardsPath(base), match: `${base}/cards`, count: due > 0 ? `${due} due` : undefined },
      { label: "Map", to: `${base}/map`, match: `${base}/map` },
      { label: "Listen", to: listenPath(base), match: `${base}/listen` },
    ];
  }, [pack, state, base]);
}

/**
 * The pack bar of Learn, Practice and Cards on desktop and tablet: a Library link, the pack title, the offline tick,
 * then the route tabs. (A phone shows a back link instead.)
 */
export function PackBar() {
  const { pack, workspaceId } = usePack();
  const tabs = usePackTabs();
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-body">
        <Link to={`/w/${workspaceId}/library`} className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
          Library
        </Link>
        <span aria-hidden className="text-muted-foreground">
          /
        </span>
        <span className="font-medium">{pack.title}</span>
        <OfflineTick className="ml-1" />
      </div>
      <PackTabs title={pack.title} tabs={tabs} />
    </div>
  );
}
