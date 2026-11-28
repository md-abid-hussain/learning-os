import { useEffect, useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { deleteTest, listMyTests, listTests, type TestRow } from "../exam/tests";
import { getExamStore } from "../exam/local";
import { packForTest } from "../exam/useTest";
import { availability } from "../exam/timing";
import { groupMessage, useLoad } from "../lib/useLoad";
import type { ClassView } from "../ClassroomPage";
import { displayLocale } from "@/lib/locale";

const when = (ms: number) => new Date(ms).toLocaleString(displayLocale(), { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const STATE = { before: "Scheduled", open: "Open", closed: "Closed" } as const;
/** Status pills (design-approved §4): open is a status, so success; never indigo, which means the cloud. */
const STATE_TONE = { before: "neutral", open: "success", closed: "outline" } as const;

/** Teacher: the class's tests, a way to build one, and the marks to confirm for each. */
export function TestsPanel({ cls }: { cls: ClassView }) {
  const { db, membership } = cls;
  const [tick, setTick] = useState(0);
  const tests = useLoad(() => (db ? listTests(db, membership.id) : Promise.resolve([] as TestRow[])), `tests:${membership.id}:${tick}`);
  const now = Date.now();
  return (
    <section aria-labelledby="tests-h" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h2 id="tests-h" className="text-h3">Tests</h2>
        <Button asChild size="sm" variant="outline">
          <Link to={`/classroom/tests/new?c=${membership.id}`}>New test</Link>
        </Button>
      </div>
      {tests.load.status === "error" && <p className="text-small text-ink-2">The tests could not be read. {groupMessage({ code: tests.load.code })}</p>}
      {tests.load.status === "ready" && tests.load.value.length === 0 && <p className="text-small text-ink-2">No tests yet. Build one from a unit's question bank and schedule it for the class.</p>}
      {tests.load.status === "ready" && tests.load.value.length > 0 && (
        <ul className="divide-y divide-line overflow-hidden rounded-[12px] border border-line" aria-label="Tests">
          {tests.load.value.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5 pl-4 pr-3">
              <div className="flex min-w-0 flex-[1_1_280px] flex-col gap-0.5">
                <p className="flex min-w-0 items-center gap-2">
                  <span className="truncate text-body font-medium">{t.title}</span>
                  <Chip tone={STATE_TONE[availability(t, now)]}>{STATE[availability(t, now)]}</Chip>
                </p>
                <p className="truncate text-caption text-ink-2">{t.questionIds.length} questions, {t.durationMinutes} minutes, {when(t.opensAt)} to {when(t.closesAt)}</p>
              </div>
              <div className="ml-auto flex items-center gap-1.5">
                <Button asChild size="sm" variant="outline">
                  <Link to={`/classroom/tests/${t.id}/review?c=${membership.id}`}>Marks to confirm</Link>
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Remove ${t.title}`}
                  onClick={async () => {
                    if (!db || !window.confirm(`Remove ${t.title}? Learner answers already sent stay on the server but are no longer reachable here.`)) return;
                    try {
                      await deleteTest(db, membership.id, t.id);
                      toast("Test removed");
                      setTick((n) => n + 1);
                    } catch (e) {
                      toast(groupMessage(e));
                    }
                  }}
                >
                  Remove
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Learner: tests for my class. Each one is downloaded to this device (with its unit) before it opens, so it runs with the network off. */
export function MyTests({ cls }: { cls: ClassView }) {
  const { db, membership, person } = cls;
  const { load } = useLoad(() => (db ? listMyTests(db, membership.id, membership.batchIds) : Promise.resolve([] as TestRow[])), `mytests:${membership.id}`);
  const list = load.status === "ready" ? load.value : null;
  const [ready, setReady] = useState<Record<string, boolean>>({});
  useEffect(() => {
    if (!list?.length) return;
    let alive = true;
    void (async () => {
      const store = getExamStore();
      for (const t of list) {
        await store.putTest(membership.id, t, Date.now());
        const stored = await store.getTest(membership.id, t.id);
        const pack = stored ? await packForTest(person.uid, membership.id, stored) : null;
        if (alive) setReady((r) => ({ ...r, [t.id]: pack !== null }));
      }
    })();
    return () => {
      alive = false;
    };
  }, [list, membership.id, person.uid]);
  if (!list || list.length === 0) return null;
  const now = Date.now();
  return (
    <section aria-labelledby="mytests-h" className="flex flex-col gap-3">
      <h2 id="mytests-h" className="text-h3">Tests</h2>
      <ul className="divide-y divide-line overflow-hidden rounded-[12px] border border-line">
        {list.map((t) => (
          <li key={t.id} className="flex items-center justify-between gap-2 px-4 py-3">
            <div className="min-w-0">
              <p className="truncate text-small font-medium">{t.title}</p>
              <p className="text-caption text-ink-2">{STATE[availability(t, now)]}, {t.durationMinutes} minutes, {when(t.opensAt)} to {when(t.closesAt)}</p>
            </div>
            <div className="flex items-center gap-2">
              {ready[t.id] && availability(t, now) !== "closed" && <Chip tone="device">Works offline</Chip>}
              <Button asChild size="sm" variant="outline">
                <Link to={`/classroom/test/${t.id}?c=${membership.id}`}>{availability(t, now) === "closed" ? "View" : "Open"}</Link>
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
