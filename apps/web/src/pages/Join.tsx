import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { useAuth } from "@/auth/AuthProvider";
import { useRuntime } from "@/ai/runtime";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { WorkspaceAvatar, roleLabel } from "@/shell/WorkspaceSwitcher";
import { announce } from "@/lib/live";
import { useTitle } from "@/lib/useTitle";
import { getServices } from "@/firebase";
import { clearJoinLink, homePath } from "@/shell/nav";
import { GroupError, inviteProblem, isMemberOf, joinWithInvite, parseInvite, readInvite, type InviteView } from "@/workspace/groups";
import { useMemberships } from "@/workspace/MembershipProvider";
import { groupMessage } from "@/workspace/useLoad";
import { Page } from "./Page";

type State =
  | { status: "checking" }
  | { status: "confirm"; invite: InviteView }
  | { status: "problem"; problem: "invalid" | "expired" | "used-up" }
  | { status: "already" }
  | { status: "guest" }
  | { status: "failed"; message: string };

const PROBLEM: Record<"invalid" | "expired" | "used-up", { title: string; body: string }> = {
  invalid: { title: "That invite link isn't valid", body: "Check you opened the whole link, or ask your teacher to send it again." },
  expired: { title: "This invite link has expired", body: "Ask your teacher for a new link or QR code." },
  "used-up": { title: "This invite link has been used up", body: "Ask your teacher for a new link or QR code." },
};

/**
 * Join with an invite link (S1.4), opened at `/join/<workspace>.<code>` by a signed-in person (a signed-out one signs in first
 * and comes back). The link is checked before anything is written; the confirm dialog says what is being joined and as which
 * role. Joining copies the role and batches from the invite and switches to the new workspace.
 */
export function Join() {
  useTitle("Join a workspace");
  // Arrived here: the link kept across sign-in has done its job.
  useEffect(() => clearJoinLink(), []);
  const { token = "" } = useParams();
  const { user } = useAuth();
  const runtime = useRuntime();
  const navigate = useNavigate();
  const { reload } = useMemberships();
  const [state, setState] = useState<State>({ status: "checking" });
  const [joining, setJoining] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const parsed = parseInvite(token);

  useEffect(() => {
    const services = getServices();
    if (!parsed) return setState({ status: "problem", problem: "invalid" });
    if (!user || !services) return;
    if (user.isAnonymous) return setState({ status: "guest" });
    if (!runtime.online) return;
    let alive = true;
    setState({ status: "checking" });
    void (async () => {
      try {
        // In the workspace already? Then there is nothing to join.
        const [invite, member] = await Promise.all([readInvite(services.db, parsed.workspaceId, parsed.code), isMemberOf(services.db, parsed.workspaceId, user.uid)]);
        if (!alive) return;
        if (member) return setState({ status: "already" });
        if (!invite) return setState({ status: "problem", problem: "invalid" });
        const problem = inviteProblem(invite, Date.now());
        setState(problem ? { status: "problem", problem } : { status: "confirm", invite });
      } catch (e) {
        if (alive) setState({ status: "failed", message: groupMessage(e) });
      }
    })();
    return () => {
      alive = false;
    };
    // The parsed link is derived from the token; only the token and the person matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, user?.uid, user?.isAnonymous, runtime.online, attempt]);

  const close = () => navigate(user ? homePath({ id: `p_${user.uid}`, role: "owner", type: "personal" }) : "/", { replace: true });

  async function join() {
    const services = getServices();
    if (!parsed || !user || !services || state.status !== "confirm") return;
    setJoining(true);
    try {
      const result = await joinWithInvite(services.db, { uid: user.uid, displayName: user.displayName, isAnonymous: user.isAnonymous }, parsed.workspaceId, parsed.code);
      reload();
      if (result === "already") return setState({ status: "already" });
      const message = `You joined ${state.invite.workspaceName}`;
      toast(message);
      announce(message);
      navigate(homePath({ id: parsed.workspaceId, role: state.invite.role, type: "group" }), { replace: true });
    } catch (e) {
      // The rules decide in the end: a creator who lost their role, or an invite used up a moment ago, reads as "not valid".
      if (e instanceof GroupError && (e.code === "expired" || e.code === "used-up")) setState({ status: "problem", problem: e.code });
      else if (e instanceof GroupError && e.code === "denied") setState({ status: "problem", problem: "invalid" });
      else setState({ status: "failed", message: groupMessage(e) });
    } finally {
      setJoining(false);
    }
  }

  const invite = state.status === "confirm" ? state.invite : null;
  const batches = invite?.batchIds.length ?? 0;
  const confirmText = invite
    ? `You'll join ${invite.workspaceName} as ${/^[aeiou]/i.test(roleLabel(invite.role)) ? "an" : "a"} ${roleLabel(invite.role)}${batches > 0 ? `, in ${batches === 1 ? "one batch" : `${batches} batches`}` : ""}. ${invite.role === "learner" ? "Your teacher will see your progress in this workspace." : "You'll be able to see learners' progress."}`
    : "";

  return (
    <Page width="reader">
      {state.status === "checking" && runtime.online && (
        <div role="status" className="flex items-center gap-2 text-body text-muted-foreground">
          <Spinner aria-hidden />
          Checking the invite link…
        </div>
      )}
      {!runtime.online && state.status === "checking" && (
        <p role="status" className="text-body text-muted-foreground">
          Checking an invite link needs the internet. Try again when you're online.
        </p>
      )}

      <Dialog open={state.status === "confirm"} onOpenChange={(open) => !open && !joining && close()}>
        <DialogContent onOpenAutoFocus={(e) => (e.preventDefault(), document.getElementById("join-confirm")?.focus())}>
          <DialogHeader>
            <DialogTitle>Join {invite?.workspaceName}?</DialogTitle>
            <DialogDescription className="sr-only">Confirm joining this workspace.</DialogDescription>
          </DialogHeader>
          <div className="flex items-start gap-3 rounded-lg border p-3">
            <WorkspaceAvatar name={invite?.workspaceName ?? ""} className="size-10" />
            <div className="min-w-0">
              <p className="break-words text-body font-semibold">{invite?.workspaceName}</p>
              <p className="text-body text-muted-foreground">{confirmText}</p>
            </div>
          </div>
          <p className="text-caption text-muted-foreground">From an invite link shared by someone in this workspace.</p>
          <DialogFooter>
            <Button variant="ghost" onClick={close} disabled={joining}>
              Cancel
            </Button>
            <Button id="join-confirm" onClick={() => void join()} disabled={joining || !runtime.online} aria-busy={joining}>
              {joining && <Spinner aria-hidden />}
              {joining ? "Joining…" : `Join ${invite?.workspaceName ?? ""}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={state.status === "problem"} onOpenChange={(open) => !open && close()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{state.status === "problem" ? PROBLEM[state.problem].title : ""}</DialogTitle>
            <DialogDescription role="alert">{state.status === "problem" ? PROBLEM[state.problem].body : ""}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button autoFocus onClick={close}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={state.status === "already"} onOpenChange={(open) => !open && close()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>You're already in this workspace</DialogTitle>
            <DialogDescription>It's in your workspace list.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              autoFocus
              onClick={() => {
                if (parsed) navigate(`/w/${parsed.workspaceId}`, { replace: true });
              }}
            >
              Open it
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={state.status === "guest"} onOpenChange={(open) => !open && close()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create an account to join</DialogTitle>
            <DialogDescription role="alert">Guests can't join a workspace. Create an account from the menu at the top right, then open the link again. Your work stays with you.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button autoFocus onClick={close}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={state.status === "failed"} onOpenChange={(open) => !open && close()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>We couldn't check that link</DialogTitle>
            <DialogDescription role="alert">{state.status === "failed" ? state.message : ""}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={close}>
              Close
            </Button>
            <Button autoFocus onClick={() => (setState({ status: "checking" }), setAttempt((n) => n + 1))}>
              Try again
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Page>
  );
}
