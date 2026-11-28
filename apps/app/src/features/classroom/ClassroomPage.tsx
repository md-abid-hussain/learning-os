import { GraduationCap, Plus } from "lucide-react";
import { useId, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useAuth } from "@/auth/AuthProvider";
import { useTitle } from "@/lib/useTitle";
import { cn } from "@/lib/utils";
import { createClass, isStaff, ROLE_WORD, useClasses, usePerson } from "./lib/classes";
import { leaveWorkspace, parseInvite, type Membership, type Person } from "./lib/groups";
import { groupMessage } from "./lib/useLoad";
import { AssignPanel, MyAssignments } from "./ui/AssignPanel";
import { InvitePanel } from "./ui/InvitePanel";
import { InsightsPanel } from "./ui/InsightsPanel";
import { MyTests, TestsPanel } from "./ui/TestsPanel";
import { PolicyNotice, PolicyPanel } from "./ui/PolicyPanel";
import { PeoplePanel } from "./ui/PeoplePanel";
import { panelId, SectionToggle, tabId, type SectionOption } from "./ui/SectionToggle";
import { SUMMARY, SummaryChevron } from "./ui/SummaryChevron";
import type { Firestore } from "firebase/firestore";

/** What every panel of a class needs: the database, who is asking and their membership of this class. */
export interface ClassView {
  db: Firestore | null;
  person: Person;
  membership: Membership;
}

const field = "h-8 min-w-0 flex-1 rounded-[8px] border border-line bg-surface px-2.5 text-small text-ink";

function Gate({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex max-w-[640px] flex-col gap-3 pt-6">
      <h1 className="text-h1">Classroom</h1>
      {children}
    </div>
  );
}

function NewClass({ onCreated }: { onCreated(id: string): void }) {
  const { db, person } = usePerson();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!db || !name.trim()) return;
    setBusy(true);
    try {
      const { membership } = await createClass(db, person, name);
      toast("Class created");
      setName("");
      onCreated(membership.id);
    } catch (err) {
      toast(groupMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={(e) => void submit(e)} className="flex gap-2">
      <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Name of a new class" aria-label="Name of a new class" className={field} />
      <Button size="sm" type="submit" disabled={busy || !name.trim() || !db}>
        <Plus aria-hidden /> Create
      </Button>
    </form>
  );
}

function JoinByLink() {
  const navigate = useNavigate();
  const [text, setText] = useState("");
  const [bad, setBad] = useState(false);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const invite = parseInvite(text);
        if (!invite) return setBad(true);
        navigate(`/join/${invite.workspaceId}.${invite.code}`);
      }}
      className="flex flex-col gap-1.5"
    >
      <div className="flex gap-2">
        <input value={text} onChange={(e) => (setText(e.target.value), setBad(false))} placeholder="Paste an invite link" aria-label="Paste an invite link" className={field} />
        <Button size="sm" variant="outline" type="submit" disabled={!text.trim()}>
          Join
        </Button>
      </div>
      {bad && <p role="alert" className="text-caption text-danger">That isn't an invite link.</p>}
    </form>
  );
}

type Section = "units" | "tests" | "insights" | "invite" | "people" | "policy";
const SECTIONS: readonly SectionOption<Section>[] = [
  { id: "units", label: "Units" },
  { id: "tests", label: "Tests" },
  { id: "insights", label: "Insights" },
  { id: "invite", label: "Invite" },
  { id: "people", label: "People" },
  { id: "policy", label: "Policy" },
];

function ClassBody({ cls, onLeft }: { cls: ClassView; onLeft(): void }) {
  const { membership, db, person } = cls;
  const [leaving, setLeaving] = useState(false);
  const tabBase = useId();
  const [params, setParams] = useSearchParams();
  const sections = SECTIONS.filter((o) => o.id !== "policy" || membership.role === "owner" || membership.role === "admin");
  const section = sections.find((o) => o.id === params.get("s"))?.id ?? "tests";
  const choose = (id: Section) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        next.set("s", id);
        return next;
      },
      { replace: true },
    );
  async function leave() {
    if (!db) return;
    try {
      await leaveWorkspace(db, membership.id, person.uid);
      toast("You left the class");
      onLeft();
    } catch (e) {
      toast(groupMessage(e));
    }
  }
  return (
    <section aria-labelledby="class-h" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="class-h" className="text-h2">{membership.name}</h2>
          <Chip tone="outline">{ROLE_WORD[membership.role]}</Chip>
        </div>
        {isStaff(membership.role) && <SectionToggle label="Class sections" options={sections} value={section} onChange={choose} idBase={tabBase} />}
      </div>
      <PolicyNotice classId={membership.id} />
      {isStaff(membership.role) ? (
        <>
          <div role="tabpanel" id={panelId(tabBase)} aria-labelledby={tabId(tabBase, section)} className="flex flex-col gap-6">
            {section === "units" && <AssignPanel cls={cls} />}
            {section === "tests" && <TestsPanel cls={cls} />}
            {section === "insights" && <InsightsPanel cls={cls} />}
            {section === "invite" && <InvitePanel cls={cls} />}
            {section === "people" && <PeoplePanel cls={cls} />}
            {section === "policy" && <PolicyPanel cls={cls} />}
          </div>
        </>
      ) : (
        <>
          <MyAssignments cls={cls} />
          <MyTests cls={cls} />
        </>
      )}
      {membership.role !== "owner" && (
        <div>
          <Button size="sm" variant="ghost" onClick={() => setLeaving(true)}>
            Leave this class
          </Button>
          <ConfirmDialog
            open={leaving}
            onOpenChange={setLeaving}
            title={`Leave ${membership.name}?`}
            body="You will no longer be a member of this class. You can join again with an invite link."
            keep="Stay in the class"
            confirm="Leave"
            onConfirm={() => void leave()}
          />
        </div>
      )}
    </section>
  );
}

/** Classes: the ones I run or have joined, a way to start one, and the invite link with its QR code. */
export function Component() {
  useTitle("Classroom");
  const auth = useAuth();
  const { classes, status, reload } = useClasses();
  const { db, person } = usePerson();
  const [params, setParams] = useSearchParams();

  if (auth.status === "unconfigured") return <Gate><p className="text-body text-ink-2">Classes need an account, and accounts are not set up in this build.</p></Gate>;
  if (auth.status !== "ready") return <Gate><div className="h-24 animate-pulse rounded-[12px] bg-surface-2" aria-hidden /></Gate>;
  if (auth.isGuest) {
    return (
      <Gate>
        <p className="text-body text-ink-2">Share a course as a class, hand out units and tests, and see how everyone is doing. Running or joining a class needs an account, and your work stays when you sign in.</p>
        <div>
          <Button asChild>
            <Link to="/sign-in">Sign in</Link>
          </Button>
        </div>
      </Gate>
    );
  }

  const current = classes.find((c) => c.id === params.get("c")) ?? classes[0] ?? null;
  const select = (id: string) => setParams({ c: id }, { replace: true });

  return (
    <div className="mx-auto flex w-full max-w-[920px] flex-col gap-5">
      <header className="flex flex-col gap-1">
        <h1 className="text-h1">Classroom</h1>
        <p className="text-small text-ink-2">{current && !isStaff(current.role) ? "Your units and tests from your teacher." : "Share a course as a class, hand out units and tests, and see how everyone is doing."}</p>
      </header>
      {status === "loading" && <div className="h-24 animate-pulse rounded-[12px] bg-surface-2" aria-hidden />}
      {status === "error" && (
        <p className="text-small text-ink-2">
          Your classes couldn't be read. Try again when you're online.{" "}
          <button type="button" onClick={reload} className="underline">Try again</button>
        </p>
      )}
      {classes.length > 0 && (
        <div role="tablist" aria-label="Your classes" className="flex flex-wrap gap-1">
          {classes.map((c) => (
            <button key={c.id} id={`class-tab-${c.id}`} type="button" role="tab" aria-selected={current?.id === c.id} aria-controls="class-panel" tabIndex={current?.id === c.id ? 0 : -1} onClick={() => select(c.id)} className={cn("h-7 whitespace-nowrap rounded-[7px] px-2.5 text-small font-medium transition-colors", current?.id === c.id ? "bg-surface-2 text-ink" : "text-ink-2 hover:bg-surface-2 hover:text-ink")}>
              {c.name}
            </button>
          ))}
        </div>
      )}
      {status === "ready" && classes.length === 0 && (
        <div className="flex flex-col items-start gap-2 rounded-[12px] border border-line p-5">
          <GraduationCap className="size-6 text-ink-2" aria-hidden />
          <p className="text-body font-medium">No classes yet</p>
          <p className="text-small text-ink-2">Start one below, or join with a link your teacher sent.</p>
        </div>
      )}
      {current && (
        <div role="tabpanel" id="class-panel" aria-labelledby={`class-tab-${current.id}`}>
          <ClassBody key={current.id} cls={{ db, person, membership: current }} onLeft={reload} />
        </div>
      )}
      <details className="group max-w-[560px] rounded-[12px] border border-line" open={classes.length === 0 && status === "ready"}>
        <summary className={SUMMARY}>
          Start or join a class
          <SummaryChevron />
        </summary>
        <div className="grid gap-4 border-t border-line p-4">
          <NewClass onCreated={(id) => (reload(), select(id))} />
          <JoinByLink />
        </div>
      </details>
    </div>
  );
}
