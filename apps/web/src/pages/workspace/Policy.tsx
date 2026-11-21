import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { MAX_CLOUD_CALLS_PER_DAY, type WorkspacePolicy } from "@learning-os/schema";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useTitle } from "@/lib/useTitle";
import { announce } from "@/lib/live";
import { saveWorkspacePolicy, linkSharingBy } from "@/workspace/policy";
import { setWorkspacePolicy, usePolicy } from "@/workspace/policyStore";
import { groupMessage } from "@/workspace/useLoad";
import { useGroup } from "@/workspace/useGroup";
import { Page, PageHead } from "../Page";

const DEFAULT_LIMIT = 20;

/** Policy (Owner and Admin): what the workspace keeps on the device, how much cloud each learner may use, and who may share packs by link. */
export function Policy() {
  useTitle("Policy");
  const { workspace } = useGroup();
  const current = usePolicy();
  return (
    <Page>
      <PageHead title="Policy" sub={`What ${workspace.name} allows for everyone in it`} />
      {current.workspaceId !== workspace.id || current.status === "loading" ? (
        <Skeleton className="h-64 w-full" aria-hidden />
      ) : (
        // Re-created when the saved policy changes, so the form always starts from what is stored.
        <PolicyForm key={JSON.stringify(current.policy)} saved={current.policy} />
      )}
    </Page>
  );
}

function PolicyForm({ saved }: { saved: WorkspacePolicy }) {
  const { db, workspace } = useGroup();
  const [deviceOnly, setDeviceOnly] = useState(saved.deviceOnly);
  const [limited, setLimited] = useState(saved.cloudCallsPerLearnerPerDay !== undefined);
  const [limit, setLimit] = useState(String(saved.cloudCallsPerLearnerPerDay ?? DEFAULT_LIMIT));
  const [sharing, setSharing] = useState(saved.allowLinkSharing);
  const [by, setBy] = useState<"staff" | "admins">(linkSharingBy(saved));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const limitNumber = Number(limit);
  const limitValid = Number.isInteger(limitNumber) && limitNumber >= 1 && limitNumber <= MAX_CLOUD_CALLS_PER_DAY;
  const next: WorkspacePolicy = { allowLinkSharing: sharing, deviceOnly };
  if (limited && limitValid) next.cloudCallsPerLearnerPerDay = limitNumber;
  if (sharing) next.linkSharingBy = by;
  const dirty = JSON.stringify(next) !== JSON.stringify(saved);
  const canSave = dirty && (!limited || limitValid) && !saving && db !== null;

  async function save() {
    if (!db) return;
    setSaving(true);
    setError(null);
    try {
      await saveWorkspacePolicy(db, workspace.id, next);
      // The saved policy applies on this device straight away; other devices pick it up within a few minutes.
      setWorkspacePolicy(workspace.id, next);
      announce("Policy saved");
      toast.success("Policy saved");
    } catch (e) {
      setError(groupMessage({ code: (e as { code?: string }).code === "permission-denied" ? "denied" : "offline" }));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <Section id="device-only-h" title="Keep AI on devices">
        <Option checked={deviceOnly} onChange={setDeviceOnly} label="Device only" sub="Nothing in this workspace goes to the cloud. Every AI task runs on the person's own device, or waits until one is ready." />
        {deviceOnly && (
          <div role="note" className="rounded-lg border bg-muted/40 p-3 text-caption">
            <p className="font-medium text-body">What stops working while this is on</p>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              <li>Building packs from PDFs, photos and long documents (the cloud reads them). Short pasted notes still build on the device.</li>
              <li>The full worked solutions in Snap &amp; Solve. Hints still come from the device.</li>
              <li>Diagrams and checked numeric answers in new packs, and the cloud's second look at an answer the device is unsure of.</li>
            </ul>
            <p className="mt-2 text-muted-foreground">Devices without an on-device model can't run AI here at all. This applies while working in this workspace, not in anyone's Personal workspace.</p>
          </div>
        )}
      </Section>

      <Section id="limit-h" title="Cloud use per learner">
        <Option checked={limited} onChange={setLimited} label="Limit cloud runs each learner can use in a day" sub="On-device help is never limited. Teachers, Admins and Owners aren't held to it." disabled={deviceOnly} />
        {limited && !deviceOnly && (
          <label className="flex flex-wrap items-center gap-2 pl-7 text-body">
            <span>Cloud runs per learner per day</span>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={MAX_CLOUD_CALLS_PER_DAY}
              value={limit}
              onChange={(e) => setLimit(e.target.value)}
              aria-invalid={!limitValid}
              aria-describedby="limit-help"
              className="h-9 w-24 rounded-md border bg-background px-2 pointer-coarse:h-11"
            />
          </label>
        )}
        <p id="limit-help" className={limited && !limitValid && !deviceOnly ? "text-caption text-destructive" : "text-caption text-muted-foreground"}>
          {limited && !limitValid && !deviceOnly
            ? `Enter a whole number from 1 to ${MAX_CLOUD_CALLS_PER_DAY}.`
            : "This is a guide, not a hard cap: each learner's device counts its own cloud runs, so someone using more than one device can go past it. Learners see how many they have left."}
        </p>
      </Section>

      <Section id="share-h" title="Sharing packs by link">
        <Option checked={sharing} onChange={setSharing} label="Allow copy-by-link sharing" sub="A link lets any signed-in person copy a published pack. Turning this off also stops links already shared." />
        {sharing && (
          <fieldset className="space-y-2 pl-7">
            <legend className="text-body font-medium">Who can create a link</legend>
            <Radio name="by" checked={by === "staff"} onChange={() => setBy("staff")} label="Teachers, Admins and Owners" />
            <Radio name="by" checked={by === "admins"} onChange={() => setBy("admins")} label="Admins and Owners only" />
          </fieldset>
        )}
      </Section>

      {error && (
        <p role="alert" className="text-body text-destructive">
          {error}
        </p>
      )}
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={!canSave} className="pointer-coarse:h-11">
          {saving ? "Saving…" : "Save policy"}
        </Button>
        {dirty && !saving && (
          <Button type="button" variant="ghost" onClick={() => (setDeviceOnly(saved.deviceOnly), setLimited(saved.cloudCallsPerLearnerPerDay !== undefined), setLimit(String(saved.cloudCallsPerLearnerPerDay ?? DEFAULT_LIMIT)), setSharing(saved.allowLinkSharing), setBy(linkSharingBy(saved)))}>
            Discard changes
          </Button>
        )}
      </div>
    </form>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="space-y-3">
      <h2 id={id} className="font-display text-title-s font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Option({ checked, onChange, label, sub, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; sub: string; disabled?: boolean }) {
  return (
    <label className="flex items-start gap-3 rounded-lg border bg-card p-3 pointer-coarse:min-h-11">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="mt-1 size-4" />
      <span>
        <span className="block text-body font-medium">{label}</span>
        <span className="block text-caption text-muted-foreground">{sub}</span>
      </span>
    </label>
  );
}

function Radio({ name, checked, onChange, label }: { name: string; checked: boolean; onChange: () => void; label: string }) {
  return (
    <label className="flex items-center gap-2 text-body pointer-coarse:min-h-11">
      <input type="radio" name={name} checked={checked} onChange={onChange} className="size-4" />
      {label}
    </label>
  );
}
