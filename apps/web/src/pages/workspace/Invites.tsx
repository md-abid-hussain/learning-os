import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { toast } from "sonner";
import { Copy } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { announce } from "@/lib/live";
import { createInvite, inviteToken, listInvites, setInviteDisabled, type BatchRow, type InviteRow } from "@/workspace/groups";
import { groupMessage, useLoad } from "@/workspace/useLoad";
import { INVITE_ROLES_FOR, ROLE_LABEL, useGroup } from "@/workspace/useGroup";

/** The full link for an invite, on this app's own address. */
export const inviteUrl = (workspaceId: string, code: string) => `${location.origin}/join/${inviteToken(workspaceId, code)}`;

/** A QR code for a link, drawn as an image so nothing from the generator is placed in the page as markup. */
export function QrImage({ text, className }: { text: string; className?: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    QRCode.toString(text, { type: "svg", margin: 1, errorCorrectionLevel: "M" }).then(
      (svg) => alive && setSrc(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`),
      () => alive && setSrc(null),
    );
    return () => {
      alive = false;
    };
  }, [text]);
  return src ? <img src={src} alt="QR code for the invite link" className={className ?? "size-48 rounded-md border bg-white p-2"} /> : <Skeleton className="size-48" aria-hidden />;
}

/** Create an invite: a role, the batches it joins, how many people may use it and for how long. Shows the link and its QR code. */
export function InviteDialog({ open, onOpenChange, batches, defaultBatchId, onCreated }: { open: boolean; onOpenChange(open: boolean): void; batches: BatchRow[]; defaultBatchId?: string; onCreated(): void }) {
  const { db, person, workspace, myBatchIds } = useGroup();
  const roles = INVITE_ROLES_FOR[workspace.role];
  const [role, setRole] = useState<"admin" | "teacher" | "learner">("learner");
  const [chosen, setChosen] = useState<string[]>(defaultBatchId ? [defaultBatchId] : []);
  const [maxUses, setMaxUses] = useState(30);
  const [days, setDays] = useState(14);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);

  // A Teacher may only invite to batches they belong to; everyone else to any batch.
  const allowed = workspace.role === "teacher" ? batches.filter((b) => myBatchIds.includes(b.id)) : batches;
  const needsBatch = workspace.role === "teacher";
  useEffect(() => {
    if (open) {
      setLink(null);
      setError(null);
      setChosen(defaultBatchId ? [defaultBatchId] : []);
      setRole(roles[0] ?? "learner");
    }
    // Reopening starts from a clean form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, defaultBatchId]);

  async function create() {
    if (!db) return;
    setBusy(true);
    setError(null);
    try {
      const code = await createInvite(db, person, workspace, { role, batchIds: role === "learner" ? chosen : [], maxUses: role === "learner" ? maxUses : 1, days });
      setLink(inviteUrl(workspace.id, code));
      announce("Invite link created.");
      onCreated();
    } catch (e) {
      setError(groupMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      toast("Link copied");
    } catch {
      toast("Couldn't copy. Select the link and copy it.");
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{link ? "Share this invite" : "Invite people"}</DialogTitle>
          <DialogDescription>{link ? "Anyone with this link who signs in can join. There are no codes to type." : `Create a link or QR code for ${workspace.name}.`}</DialogDescription>
        </DialogHeader>
        {link ? (
          <div className="space-y-3">
            <div className="flex justify-center">
              <QrImage text={link} />
            </div>
            <Field>
              <FieldLabel htmlFor="invite-link">Invite link</FieldLabel>
              <div className="flex gap-2">
                <Input id="invite-link" readOnly value={link} onFocus={(e) => e.currentTarget.select()} className="min-w-0 font-mono text-caption" />
                <Button type="button" variant="outline" onClick={() => void copy()} className="pointer-coarse:h-11">
                  <Copy aria-hidden />
                  Copy
                </Button>
              </div>
            </Field>
            <DialogFooter>
              <Button onClick={() => onOpenChange(false)}>Done</Button>
            </DialogFooter>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void create();
            }}
            className="space-y-4"
          >
            {roles.length > 1 && (
              <Field>
                <FieldLabel htmlFor="invite-role">Role</FieldLabel>
                <select id="invite-role" value={role} onChange={(e) => setRole(e.target.value as typeof role)} className="h-9 w-full rounded-md border bg-transparent px-3 text-body pointer-coarse:h-11">
                  {roles.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_LABEL[r]}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {role === "learner" && (
              <fieldset className="space-y-2">
                <legend className="mb-1 text-body font-medium">Batches they join{needsBatch ? "" : " (optional)"}</legend>
                {allowed.length === 0 && <p className="text-body text-muted-foreground">{needsBatch ? "You're not in any batch yet. An Owner or Admin adds you to one." : "No batches yet. Create one on the Batches screen first, or invite without a batch."}</p>}
                {allowed.map((b) => (
                  <label key={b.id} className="flex items-center gap-3 rounded-lg border p-3 pointer-coarse:min-h-11">
                    <input type="checkbox" checked={chosen.includes(b.id)} onChange={(e) => setChosen((c) => (e.target.checked ? [...c, b.id] : c.filter((x) => x !== b.id)))} className="size-4" />
                    <span className="text-body">{b.name}</span>
                  </label>
                ))}
              </fieldset>
            )}
            <div className="grid grid-cols-2 gap-3">
              {role === "learner" && (
                <Field>
                  <FieldLabel htmlFor="invite-uses">People who can use it</FieldLabel>
                  <Input id="invite-uses" type="number" min={1} max={1000} value={maxUses} onChange={(e) => setMaxUses(Math.max(1, Math.min(1000, Number(e.target.value) || 1)))} />
                </Field>
              )}
              <Field>
                <FieldLabel htmlFor="invite-days">Expires in</FieldLabel>
                <select id="invite-days" value={days} onChange={(e) => setDays(Number(e.target.value))} className="h-9 w-full rounded-md border bg-transparent px-3 text-body pointer-coarse:h-11">
                  {[1, 7, 14, 30, 90].map((d) => (
                    <option key={d} value={d}>
                      {d} {d === 1 ? "day" : "days"}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            {role !== "learner" && <p className="text-caption text-muted-foreground">{role === "admin" ? "An admin" : "A teacher"} link works once, for one person.</p>}
            {error && (
              <Alert variant="destructive" role="alert">
                <AlertDescription className="text-foreground">{error}</AlertDescription>
              </Alert>
            )}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy || !db || (role === "learner" && needsBatch && chosen.length === 0)}>
                {busy && <Spinner aria-hidden />}
                Create link
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** The invites this person may see (by their role), with how much of each is used, and a way to turn one off. */
export function InviteList({ batches, refreshKey }: { batches: BatchRow[]; refreshKey: number }) {
  const { db, workspace } = useGroup();
  const { person } = useGroup();
  const { load, reload } = useLoad(() => (db ? listInvites(db, workspace.id, { uid: person.uid, role: workspace.role }) : Promise.resolve([] as InviteRow[])), `invites:${workspace.id}:${refreshKey}`);
  const name = (id: string) => batches.find((b) => b.id === id)?.name ?? "a batch";

  async function toggle(invite: InviteRow) {
    if (!db) return;
    try {
      await setInviteDisabled(db, workspace.id, invite.code, !invite.disabled);
      toast(invite.disabled ? "Invite turned on" : "Invite turned off");
      reload();
    } catch (e) {
      toast(groupMessage(e));
    }
  }

  if (load.status === "loading") return <Skeleton className="h-16 w-full" aria-hidden />;
  if (load.status === "error") return <p className="text-body text-muted-foreground">The invites couldn't be read. {load.code === "denied" ? "Your role can't see them." : "Try again when you're online."}</p>;
  if (load.value.length === 0) return <p className="text-body text-muted-foreground">No invites yet.</p>;
  const now = Date.now();
  return (
    <ul className="divide-y rounded-lg border bg-card" aria-label="Invites">
      {load.value.map((invite) => {
        const state = invite.disabled ? "Turned off" : invite.expiresAt <= now ? "Expired" : invite.uses >= invite.maxUses ? "Used up" : "Active";
        return (
          <li key={invite.code} className="flex flex-wrap items-center justify-between gap-2 p-3">
            <div className="min-w-0">
              <p className="text-body font-medium">
                {ROLE_LABEL[invite.role]} invite · {state}
              </p>
              <p className="text-caption text-muted-foreground">
                {invite.uses} of {invite.maxUses} used · expires {new Date(invite.expiresAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}
                {invite.batchIds.length > 0 ? ` · ${invite.batchIds.map(name).join(", ")}` : ""}
              </p>
            </div>
            <div className="flex gap-2">
              {state === "Active" && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void navigator.clipboard?.writeText(inviteUrl(workspace.id, invite.code)).then(() => toast("Link copied"), () => toast("Couldn't copy."))}
                  className="pointer-coarse:h-11"
                >
                  <Copy aria-hidden />
                  Copy link
                </Button>
              )}
              {(invite.disabled ? workspace.role !== "teacher" : true) && (state === "Active" || state === "Turned off") && (
                <Button size="sm" variant="ghost" onClick={() => void toggle(invite)} className="pointer-coarse:h-11">
                  {invite.disabled ? "Turn on" : "Turn off"}
                </Button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
