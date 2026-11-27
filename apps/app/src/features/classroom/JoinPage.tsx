import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Reveal } from "@/components/fx";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/auth/AuthProvider";
import { forgetJoin, rememberJoin } from "@/auth/pendingJoin";
import { useTitle } from "@/lib/useTitle";
import { usePerson } from "./lib/classes";
import { inviteProblem, isMemberOf, joinWithInvite, parseInvite, readInvite } from "./lib/groups";
import { ProgressNotice } from "./ui/ProgressNotice";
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
    <Reveal className="flex max-w-[560px] flex-col gap-3 pt-6">
      <h1 className="font-serif text-h2">Join a class</h1>
      {body}
    </Reveal>
  );

  if (!invite) return shell(<p className="text-body text-ink-2">This doesn't look like an invite link. Ask your teacher to send it again.</p>);
  if (auth.status === "unconfigured") return shell(<p className="text-body text-ink-2">Accounts are not set up in this build, so classes are not available.</p>);
  if (auth.status !== "ready" || load.status === "loading") return shell(<div className="h-20 animate-pulse rounded-card bg-surface-2" aria-hidden />);
  if (guest) {
    return shell(
      <>
        <p className="text-body text-ink-2">You've been invited to join a class.</p>
        <ProgressNotice />
        <p className="text-small text-ink-2">Joining needs an account. Your work on this device stays when you sign in, and you come back to this invite.</p>
        <div>
          <Button asChild>
            <Link to="/sign-in">Sign in to join</Link>
          </Button>
        </div>
      </>,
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
    <>
      <p className="text-body text-ink-2">
        You've been invited to <span className="font-medium text-ink">{view.workspaceName}</span>.
      </p>
      {!problem && <ProgressNotice />}
      {problem && <p role="alert" className="text-body text-danger">{WHY[problem]}</p>}
      {!problem && auth.isGuest && (
        <>
          <p className="text-small text-ink-2">Joining needs an account. Your work on this device stays when you sign in.</p>
          <div>
            <Button asChild>
              <Link to="/sign-in">Sign in to join</Link>
            </Button>
          </div>
        </>
      )}
      {!problem && !auth.isGuest && (already ? (
        <div>
          <Button asChild>
            <Link to={`/classroom?c=${invite.workspaceId}`}>You're already in. Open the class</Link>
          </Button>
        </div>
      ) : (
        <div>
          <Button onClick={() => void join()} disabled={busy || !ready}>
            {busy ? "Joining" : ready ? "Join the class" : "Getting your account ready…"}
          </Button>
        </div>
      ))}
      {error && <p role="alert" className="text-small text-danger">{error}</p>}
    </>,
  );
}
