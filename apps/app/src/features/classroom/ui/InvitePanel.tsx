import { Copy } from "lucide-react";
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { SUMMARY, SummaryChevron } from "./SummaryChevron";
import { cn } from "@/lib/utils";
import { everyoneBatch } from "../lib/classes";
import { Select } from "./Select";
import { createInvite, inviteToken, listInvites, setInviteDisabled, type InviteRow } from "../lib/groups";
import { groupMessage, useLoad } from "../lib/useLoad";
import type { ClassView } from "../ClassroomPage";
import { displayLocale } from "@/lib/locale";

/** The full link for an invite, on this app's own address. */
export const inviteUrl = (classId: string, code: string) => `${location.origin}/join/${inviteToken(classId, code)}`;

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
  return src ? <img src={src} alt="QR code for the invite link" className={cn("size-44 rounded-control border border-line bg-white p-2", className)} /> : <div className={cn("size-44 animate-pulse rounded-control bg-surface-2", className)} aria-hidden />;
}

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast("Link copied");
  } catch {
    toast("Couldn't copy. Select the link and copy it.");
  }
}

const field = "h-10 rounded-control border border-line bg-surface px-3 text-small text-ink";

/** Make an invite link for the class, with its QR code, and turn earlier ones on or off. Learners only: teacher invites come with the people list. */
export function InvitePanel({ cls }: { cls: ClassView }) {
  const { db, person, membership } = cls;
  const [days, setDays] = useState(14);
  const [maxUses, setMaxUses] = useState(30);
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const { load, reload } = useLoad(() => (db ? listInvites(db, membership.id, { uid: person.uid, role: membership.role }) : Promise.resolve([] as InviteRow[])), `invites:${membership.id}:${tick}`);

  useEffect(() => {
    setLink(null);
    setProblem(null);
  }, [membership.id]);

  async function create() {
    if (!db) return;
    setBusy(true);
    setProblem(null);
    try {
      const batch = await everyoneBatch(db, membership.id);
      const code = await createInvite(db, person, membership, { role: "learner", batchIds: batch ? [batch.id] : [], maxUses, days });
      setLink(inviteUrl(membership.id, code));
      setTick((n) => n + 1);
    } catch (e) {
      setProblem(groupMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function toggle(invite: InviteRow) {
    if (!db) return;
    try {
      await setInviteDisabled(db, membership.id, invite.code, !invite.disabled);
      toast(invite.disabled ? "Invite turned on" : "Invite turned off");
      reload();
    } catch (e) {
      toast(groupMessage(e));
    }
  }

  const now = Date.now();
  return (
    <section aria-labelledby="invite-h" className="flex flex-col gap-4">
      <h2 id="invite-h" className="font-serif text-h3">Invite learners</h2>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-caption text-ink-2">
          Expires in
          <Select value={days} onChange={(e) => setDays(Number(e.target.value))} className="w-36">
            {[1, 7, 14, 30, 90].map((d) => (
              <option key={d} value={d}>
                {d} {d === 1 ? "day" : "days"}
              </option>
            ))}
          </Select>
        </label>
        <label className="flex flex-col gap-1 text-caption text-ink-2">
          People who can use it
          <input type="number" min={1} max={1000} value={maxUses} onChange={(e) => setMaxUses(Math.max(1, Math.min(1000, Number(e.target.value) || 1)))} className={cn(field, "w-28")} />
        </label>
        <Button size="sm" onClick={() => void create()} disabled={busy || !db}>
          {busy ? "Making link" : "Make a link"}
        </Button>
      </div>
      {problem && <p role="alert" className="text-small text-danger">{problem}</p>}
      {link && (
        <div className="flex flex-col items-start gap-3 rounded-card border border-line bg-surface p-4 sm:flex-row sm:items-center">
          <QrImage text={link} />
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <p className="text-small text-ink-2">Anyone with this link who signs in joins {membership.name}. There are no codes to type.</p>
            <div className="flex gap-2">
              <input readOnly value={link} aria-label="Invite link" onFocus={(e) => e.currentTarget.select()} className={cn(field, "min-w-0 flex-1 font-mono text-caption")} />
              <Button size="sm" variant="outline" onClick={() => void copy(link)}>
                <Copy aria-hidden /> Copy
              </Button>
            </div>
          </div>
        </div>
      )}
      {load.status === "ready" && load.value.length > 0 && (
        <details className="group rounded-card border border-line bg-surface">
          <summary className={SUMMARY}>
            <span className="flex items-center gap-2">
              Earlier links <Chip tone="neutral">{load.value.length}</Chip>
            </span>
            <SummaryChevron />
          </summary>
          <ul className="divide-y divide-line border-t border-line">
            {load.value.map((invite) => {
              const state = invite.disabled ? "Turned off" : invite.expiresAt <= now ? "Expired" : invite.uses >= invite.maxUses ? "Used up" : "Active";
              return (
                <li key={invite.code} className="flex flex-wrap items-center justify-between gap-2 p-3">
                  <div className="min-w-0">
                    <p className="text-small font-medium">
                      {state} · {invite.uses} of {invite.maxUses} used
                    </p>
                    <p className="text-caption text-ink-2">Expires {new Date(invite.expiresAt).toLocaleDateString(displayLocale(), { day: "numeric", month: "short" })}</p>
                  </div>
                  <div className="flex gap-2">
                    {state === "Active" && (
                      <Button size="sm" variant="outline" onClick={() => void copy(inviteUrl(membership.id, invite.code))}>
                        <Copy aria-hidden /> Copy
                      </Button>
                    )}
                    {(state === "Active" || state === "Turned off") && (
                      <Button size="sm" variant="ghost" onClick={() => void toggle(invite)}>
                        {invite.disabled ? "Turn on" : "Turn off"}
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </details>
      )}
      {load.status === "error" && <p className="text-small text-ink-2">Earlier links couldn't be read. {load.code === "denied" ? "Your role can't see them." : "Try again when you're online."}</p>}
    </section>
  );
}
