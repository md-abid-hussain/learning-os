import { Eye, GraduationCap, LogIn } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/auth/AuthProvider";
import { forgetJoin, rememberJoin } from "@/auth/pendingJoin";
import { useTitle } from "@/lib/useTitle";
import { usePerson } from "./lib/classes";
import { inviteProblem, isMemberOf, joinWithInvite, parseInvite, readInvite } from "./lib/groups";
import { PROGRESS_VISIBLE } from "./ui/ProgressNotice";
import { groupMessage, useLoad } from "./lib/useLoad";

const WHY = { invalid: "This invite link isn't valid any more.", expired: "This invite link has expired. Ask for a new one.", "used-up": "This invite link has been used up. Ask for a new one." } as const;

/** `/join/<class>.<code>`: show which class the link is for, then join it. A guest signs in first (guests cannot join classes). */
export function Component() {
  useTitle("Join a class");
  const { token = "" } = useParams();
  const invite = parseInvite(token);
  const auth = useAuth();
  const { db, person } = usePerson();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A guest who has to sign in first comes back to this invite afterwards (see `takeAfterSignIn`); a signed-in person has none to keep.
  const guest = auth.status === "ready" && auth.isGuest;
  useEffect(() => {
    if (!invite || auth.status !== "ready") return;
    if (guest) rememberJoin(token);
    else forgetJoin();
  }, [invite, guest, token, auth.status]);

  const key = invite ? `${invite.workspaceId}.${invite.code}.${auth.user?.uid ?? ""}` : "none";
  const { load } = useLoad(async () => {
    if (!invite || !db || auth.status !== "ready" || guest) return null; // the rules let only a signed-in person read an invite
    const view = await readInvite(db, invite.workspaceId, invite.code);
    const already = view && !person.isAnonymous ? await isMemberOf(db, invite.workspaceId, person.uid) : false;
    return view ? { view, already } : null;
  }, key);

  const shell = (body: React.ReactNode) => (
    <div className="mx-auto flex w-full max-w-[560px] flex-col gap-4 pt-6">
      <h1 className="text-h1">Join a class</h1>
      {body}
    </div>
  );

  if (!invite) return shell(<p className="text-body text-ink-2">This doesn't look like an invite link. Ask your teacher to send it again.</p>);
  if (auth.status === "unconfigured") return shell(<p className="text-body text-ink-2">Accounts are not set up in this build, so classes are not available.</p>);
  if (auth.status !== "ready" || load.status === "loading") return shell(<div className="h-20 animate-pulse rounded-[12px] bg-surface-2" aria-hidden />);
  if (guest) {
    return shell(
      <InviteCard
        head={<span className="min-w-0 flex-1 text-body font-medium">You've been invited to join a class.</span>}
        rows={[
          <Note key="see" icon={<Eye aria-hidden="true" className="size-4" />}>{PROGRESS_VISIBLE}</Note>,
          <Note key="account" icon={<LogIn aria-hidden="true" className="size-4" />}>Joining needs an account. Your work on this device stays, and you come back to this invite after signing in.</Note>,
        ]}
        action={
          <Button asChild>
            <Link to="/sign-in">Sign in to join</Link>
          </Button>
        }
      />,
    );
  }
  if (load.status === "error") return shell(<p className="text-body text-ink-2">The invite couldn't be read. Check your connection and reload.</p>);
  if (!load.value) return shell(<p className="text-body text-ink-2">{WHY.invalid}</p>);

  const { view, already } = load.value;
  const problem = inviteProblem(view, Date.now());

  // A new account is signed in a moment before the page has it as the person (a click then used to do nothing at all).
  const ready = Boolean(db && person.uid && !person.isAnonymous);

  async function join() {
    if (!db || !invite || !ready) {
      setError("Your account is not ready yet. Wait a moment, then try again.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await joinWithInvite(db, person, invite.workspaceId, invite.code);
      navigate(`/classroom?c=${invite.workspaceId}`, { replace: true });
    } catch (e) {
      const code = (e as { code?: string }).code;
      setError(code === "invalid" || code === "expired" || code === "used-up" ? WHY[code] : groupMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return shell(
    <InviteCard
      head={
        <span className="flex min-w-0 flex-1 flex-col gap-px">
          <span className="text-caption text-ink-2">You've been invited to</span>
          <span className="truncate text-[15px] font-semibold leading-5">{view.workspaceName}</span>
        </span>
      }
      rows={[
        problem ? (
          <p key="problem" role="alert" className="text-small text-danger">
            {WHY[problem]}
          </p>
        ) : (
          <Note key="see" icon={<Eye aria-hidden="true" className="size-4" />}>{PROGRESS_VISIBLE}</Note>
        ),
        ...(error
          ? [
              <p key="error" role="alert" className="text-small text-danger">
                {error}
              </p>,
            ]
          : []),
      ]}
      action={
        problem ? null : already ? (
          <Button asChild>
            <Link to={`/classroom?c=${invite.workspaceId}`}>You're already in. Open the class</Link>
          </Button>
        ) : (
          <Button onClick={() => void join()} disabled={busy || !ready}>
            {busy ? "Joining" : ready ? "Join the class" : "Getting your account ready…"}
          </Button>
        )
      }
    />,
  );
}

/** The invite as one panel: who invited you, what joining means, then the action on the right (mockup JoinClass). */
function InviteCard({ head, rows, action }: { head: ReactNode; rows: ReactNode[]; action: ReactNode }) {
  return (
    <section aria-label="Invite" className="divide-y divide-line overflow-hidden rounded-[12px] border border-line">
      <div className="flex items-center gap-3 px-4 py-3.5">
        <span className="grid size-8 shrink-0 place-items-center rounded-[8px] bg-surface-2 text-ink-2">
          <GraduationCap aria-hidden="true" className="size-4" />
        </span>
        {head}
      </div>
      {rows.map((row, i) => (
        <div key={i} className="px-4 py-3">
          {row}
        </div>
      ))}
      {action && <div className="flex justify-end px-4 py-3">{action}</div>}
    </section>
  );
}

function Note({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <span className="flex w-8 shrink-0 justify-center pt-px text-ink-2">{icon}</span>
      <p className="min-w-0 flex-1 text-small text-ink-2">{children}</p>
    </div>
  );
}
