import { useId, useState } from "react";
import { toast } from "sonner";
import { MAX_CLOUD_CALLS_PER_DAY, type WorkspacePolicy } from "@learning-os/schema";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { linkSharingBy, readWorkspacePolicy, saveWorkspacePolicy } from "../lib/policy";
import { setClassPolicy, useClassPolicy } from "../lib/policyStore";
import { groupMessage, useLoad } from "../lib/useLoad";
import type { ClassView } from "../ClassroomPage";

const DEFAULT_LIMIT = 20;

/** A toggle drawn as a pill, tinted when on. */
/** A setting with a switch on the right (mockup Classroom, Policy): ink when on, never a routing colour. */
function Pill({ on, onChange, label, sub, disabled }: { on: boolean; onChange(next: boolean): void; label: string; sub: string; disabled?: boolean }) {
  const id = useId();
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
      <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-0.5">
        <span id={id} className="text-body font-medium">{label}</span>
        <span className="text-caption text-ink-2">{sub}</span>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-labelledby={id}
        disabled={disabled}
        onClick={() => onChange(!on)}
        className={cn("relative ml-auto h-5 w-9 shrink-0 rounded-full transition-colors disabled:opacity-50", on ? "bg-ink" : "bg-line")}
      >
        <span aria-hidden="true" className={cn("absolute top-0.5 size-4 rounded-full bg-surface shadow-[0_1px_2px_rgb(16_17_20/.2)] transition-[left]", on ? "left-[18px]" : "left-0.5")} />
      </button>
    </div>
  );
}

/** Owner and Admin: what the class keeps on devices, how much cloud each learner may use, and who may share by link. Collapsed until opened. Enforced through the Kernel's environment (device only, daily cloud limit) and the rules (sharing). */
export function PolicyPanel({ cls }: { cls: ClassView }) {
  return (
    <section aria-labelledby="policy-h" className="flex flex-col gap-4">
      <h2 id="policy-h" className="text-h3">Policy</h2>
      <Loader cls={cls} />
    </section>
  );
}

function Loader({ cls }: { cls: ClassView }) {
  const { db, membership } = cls;
  const { load, reload } = useLoad(() => (db ? readWorkspacePolicy(db, membership.id) : Promise.reject(new Error("offline"))), `policy:${membership.id}`);
  if (load.status === "loading") return <div className="h-32 animate-pulse rounded-[12px] bg-surface-2" aria-hidden />;
  if (load.status === "error") return <p className="text-small text-ink-2">The policy could not be read. <button type="button" className="underline" onClick={reload}>Try again</button></p>;
  return <Form key={JSON.stringify(load.value)} cls={cls} saved={load.value} />;
}

function Form({ cls, saved }: { cls: ClassView; saved: WorkspacePolicy }) {
  const { db, membership } = cls;
  const [deviceOnly, setDeviceOnly] = useState(saved.deviceOnly);
  const [limited, setLimited] = useState(saved.cloudCallsPerLearnerPerDay !== undefined);
  const [limit, setLimit] = useState(String(saved.cloudCallsPerLearnerPerDay ?? DEFAULT_LIMIT));
  const [sharing, setSharing] = useState(saved.allowLinkSharing);
  const [by, setBy] = useState<"staff" | "admins">(linkSharingBy(saved));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const n = Number(limit);
  const limitValid = Number.isInteger(n) && n >= 1 && n <= MAX_CLOUD_CALLS_PER_DAY;
  const next: WorkspacePolicy = { allowLinkSharing: sharing, deviceOnly };
  if (limited && limitValid) next.cloudCallsPerLearnerPerDay = n;
  if (sharing) next.linkSharingBy = by;
  const dirty = JSON.stringify(next) !== JSON.stringify(saved);
  const canSave = dirty && (!limited || limitValid) && !saving && db !== null;

  async function save() {
    if (!db) return;
    setSaving(true);
    setError(null);
    try {
      await saveWorkspacePolicy(db, membership.id, next);
      // Applies on this device straight away; other devices pick it up within a few minutes.
      setClassPolicy(membership.id, membership.role, next);
      toast.success("Policy saved");
    } catch (e) {
      setError(groupMessage({ code: (e as { code?: string }).code === "permission-denied" ? "denied" : "offline" }));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="divide-y divide-line overflow-hidden rounded-[12px] border border-line">
      <div className="flex flex-col gap-3 px-4 py-3.5">
      <Pill on={deviceOnly} onChange={setDeviceOnly} label="Keep AI on devices" sub="While someone works on this class (its page, its units, its course), nothing they ask goes to the cloud. AI runs on their own device or waits until one is ready. Tasks keep this even if they are queued. Background jobs (building a course, reading a source) are not covered." />
      {deviceOnly && (
        <div role="note" className="rounded-[8px] bg-surface-2 p-3 text-caption">
          <p className="font-medium text-small">What stops working while this is on</p>
          <ul className="mt-1 list-disc pl-5">
            <li>Building units from long documents or photos (the cloud reads them). Short pasted notes still build on the device.</li>
            <li>The cloud's second look at an answer the device is unsure of, and cloud-only visuals.</li>
          </ul>
          <p className="mt-2 text-ink-2">Devices without an on-device model cannot run AI for this class at all. It does not apply to anyone's own courses.</p>
        </div>
      )}
      </div>
      <div className="flex flex-col gap-3 px-4 py-3.5">
        <Pill on={limited && !deviceOnly} disabled={deviceOnly} onChange={setLimited} label="Limit cloud use per learner" sub="Cloud runs each learner can use in a day while working on this class. On-device help is never limited, and teachers are not held to it. A guide, not a hard cap: each device counts its own runs." />
        {limited && !deviceOnly && (
          <label className="flex flex-wrap items-center gap-2 text-small">
            Cloud runs per learner per day
            <input type="number" inputMode="numeric" min={1} max={MAX_CLOUD_CALLS_PER_DAY} value={limit} onChange={(e) => setLimit(e.target.value)} aria-invalid={!limitValid} className="h-8 w-24 rounded-[8px] border border-line bg-surface px-3" />
            {!limitValid && <span role="alert" className="text-caption text-danger">A whole number from 1 to {MAX_CLOUD_CALLS_PER_DAY}.</span>}
          </label>
        )}
      </div>
      <div className="flex flex-col gap-3 px-4 py-3.5">
        <Pill on={sharing} onChange={setSharing} label="Allow sharing by link" sub="A link lets any signed-in person copy a published unit. Turning this off also stops links already shared." />
        {sharing && (
          <div role="radiogroup" aria-label="Who can create a link" className="flex flex-wrap gap-1.5">
            {(["staff", "admins"] as const).map((v) => (
              <button key={v} type="button" role="radio" aria-checked={by === v} onClick={() => setBy(v)} className={cn("h-8 rounded-[8px] border px-3 text-small", by === v ? "border-ink bg-surface-2 text-ink" : "border-line hover:bg-surface-2")}>
                {v === "staff" ? "Teachers and up" : "Admins and Owner"}
              </button>
            ))}
          </div>
        )}
      </div>
      </div>
      {error && <p role="alert" className="text-small text-danger">{error}</p>}
      <div>
        <Button type="submit" disabled={!canSave}>{saving ? "Saving" : "Save policy"}</Button>
      </div>
    </form>
  );
}

/** What the class policy means for this person, in one line: shown to learners and staff on the class page. Null when nothing is restricted. */
export function PolicyNotice({ classId }: { classId: string }) {
  const view = useClassPolicy(classId);
  if (view.policy.deviceOnly) return <p role="status" className="rounded-[8px] bg-surface-2 px-3 py-2.5 text-small text-ink">This class keeps AI on your device. While you work on it, nothing you ask goes to the cloud.</p>;
  if (view.runsLeft !== null) {
    return (
      <p role="status" className={cn("rounded-[8px] px-3 py-2.5 text-small text-ink", view.limitReached ? "bg-warn-soft" : "bg-surface-2")}>
        {view.limitReached ? "You have used today's cloud runs for this class. On-device help still works." : `${view.runsLeft} cloud ${view.runsLeft === 1 ? "run" : "runs"} left today for this class. On-device help is not limited.`}
      </p>
    );
  }
  return null;
}
