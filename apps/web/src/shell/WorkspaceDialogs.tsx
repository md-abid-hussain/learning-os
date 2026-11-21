import { useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { useAuth } from "@/auth/AuthProvider";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { useRuntime } from "@/ai/runtime";
import { announce } from "@/lib/live";
import { getServices } from "@/firebase";
import { createGroupWorkspace, inviteToken, parseInvite } from "@/workspace/groups";
import { useMemberships } from "@/workspace/MembershipProvider";
import { groupMessage } from "@/workspace/useLoad";

/** "Create a workspace": a group (a class or study group) or an organisation (a school or college). The creator is its Owner. */
export function CreateWorkspaceDialog({ open, onOpenChange }: { open: boolean; onOpenChange(open: boolean): void }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { reload } = useMemberships();
  const [name, setName] = useState("");
  const [type, setType] = useState<"group" | "org">("group");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create() {
    const services = getServices();
    if (!user || !services || !name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const made = await createGroupWorkspace(services.db, { uid: user.uid, displayName: user.displayName, isAnonymous: user.isAnonymous }, name, type);
      reload();
      onOpenChange(false);
      setName("");
      toast(`${made.name} is ready`);
      announce(`${made.name} is ready.`);
      navigate(`/w/${made.id}/batches`);
    } catch (e) {
      setError(groupMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void create();
          }}
          className="space-y-4"
        >
          <DialogHeader>
            <DialogTitle>Create a workspace</DialogTitle>
            <DialogDescription>You'll be its Owner. Add batches, then invite learners with a link.</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="ws-name">Workspace name</FieldLabel>
            <Input id="ws-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Maths study group" autoFocus disabled={busy} />
          </Field>
          <fieldset className="space-y-2">
            <legend className="mb-1 text-body font-medium">Kind</legend>
            {(
              [
                ["group", "Group", "A class, a tutor's students or a study group"],
                ["org", "Organisation", "A school, college or company with several teachers"],
              ] as const
            ).map(([value, label, sub]) => (
              <label key={value} className="flex items-start gap-3 rounded-lg border p-3 pointer-coarse:min-h-11">
                <input type="radio" name="ws-type" checked={type === value} onChange={() => setType(value)} disabled={busy} className="mt-1 size-4" />
                <span>
                  <span className="block text-body font-medium">{label}</span>
                  <span className="block text-caption text-muted-foreground">{sub}</span>
                </span>
              </label>
            ))}
          </fieldset>
          {error && (
            <Alert variant="destructive" role="alert">
              <AlertDescription className="text-foreground">{error}</AlertDescription>
            </Alert>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !name.trim()}>
              {busy && <Spinner aria-hidden />}
              Create workspace
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** "Join with an invite link": paste the link; there is no code field. The link is checked on the next screen. */
export function JoinLinkDialog({ open, onOpenChange }: { open: boolean; onOpenChange(open: boolean): void }) {
  const navigate = useNavigate();
  const runtime = useRuntime();
  const [text, setText] = useState("");
  const [invalid, setInvalid] = useState(false);

  function openLink() {
    const parsed = parseInvite(text);
    if (!parsed) return setInvalid(true);
    onOpenChange(false);
    setText("");
    navigate(`/join/${inviteToken(parsed.workspaceId, parsed.code)}`);
  }

  if (invalid)
    return (
      <Dialog open={open} onOpenChange={(next) => (setInvalid(false), onOpenChange(next))}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>That invite link isn't valid</DialogTitle>
            <DialogDescription role="alert">Check you opened the whole link, or ask your teacher to send it again.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button autoFocus onClick={() => (setInvalid(false), onOpenChange(false))}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            openLink();
          }}
          className="space-y-4"
        >
          <DialogHeader>
            <DialogTitle>Join with an invite link</DialogTitle>
            <DialogDescription>Open the invite link your teacher sent, or scan their QR code with this device's camera. It brings you straight here.</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="join-link">Or paste the invite link</FieldLabel>
            <Input id="join-link" value={text} onChange={(e) => setText(e.target.value)} placeholder="https://learn.example/join/…" autoFocus aria-describedby="join-link-hint" className="pointer-coarse:h-12" />
            <FieldDescription id="join-link-hint">{runtime.online ? "Links come from your teacher or admin." : "Checking an invite link needs the internet. Try again when you're online."}</FieldDescription>
          </Field>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!text.trim() || !runtime.online}>
              Open link
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
