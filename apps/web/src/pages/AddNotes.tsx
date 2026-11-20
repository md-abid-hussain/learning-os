import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Link, useNavigate } from "react-router";
import { KernelError, type Trace } from "@learning-os/kernel";
import {
  buildDevicePack,
  createPackBuilder,
  DEVICE_PIECE_CHARS,
  DeviceBuildError,
  looksNonEnglish,
  routePackBuild,
  splitIntoPieces,
  type DeviceProgress,
  type PackTier,
  type TierDecision,
} from "@learning-os/pack-builder";
import type { Pack } from "@learning-os/schema";
import { getKernel, useRuntime } from "@/ai/runtime";
import { loadDevicePrompts, loadProfiles, loadPromptSet } from "@/ai/packBuilderData";
import { RunBadge } from "@/components/ai/RunBadge";
import { RunHint } from "@/components/ai/RunBadge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Breadcrumb, BreadcrumbItem, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Textarea } from "@/components/ui/textarea";
import { announce } from "@/lib/live";
import { useTitle } from "@/lib/useTitle";
import { getPackRepository, notifyPacksChanged } from "@/packs/store";
import { useWorkspace } from "@/shell/WorkspaceContext";
import { Page, PageHead } from "./Page";

/** What the person is told about where the build will run and why. */
const REASON_TEXT: Record<TierDecision["reason"], string> = {
  "fits-on-device": "Your notes are short enough to turn into a pack on this device.",
  "offline-on-device": "You're offline, so the pack is built on this device.",
  "too-large": "Your notes are longer than this device builds in one go, so the cloud builds the pack.",
  pdf: "A PDF is read by the cloud.",
  "non-english": "On-device answers are in English, so the cloud builds this one.",
  "no-local-model": "This device has no on-device model ready, so the cloud builds the pack.",
  chosen: "You chose where to build it.",
};

const messageFor = (error: unknown): string => {
  if (error instanceof KernelError) {
    if (error.code === "NEEDS_LOCAL_MODEL") return "The on-device model isn't ready. Set it up from This device, or build in the cloud.";
    if (error.code === "TOO_LARGE_FOR_DEVICE") return "A part of your notes is too long for this device. Try shorter notes, or build in the cloud.";
    return "This couldn't run here. Try again, or build in the cloud.";
  }
  if (error instanceof DeviceBuildError) return error.message;
  return error instanceof Error && error.message ? error.message : "Something went wrong while building the pack.";
};

type Phase = { status: "idle" } | { status: "building"; progress: DeviceProgress | null; tier: PackTier } | { status: "error"; message: string };

/**
 * Add your own notes (S2.1, the short form): paste text, name it, and build a pack. Short notes with a ready local model
 * are built on this device with the on-device model alone; larger ones go to the existing cloud builder. The choice is
 * `routePackBuild`'s, and the person can override it. The full S2.1 (files, options, cloud progress) comes later.
 */
export function AddNotes() {
  useTitle("Add your own notes");
  const { workspace } = useWorkspace();
  const runtime = useRuntime();
  const navigate = useNavigate();
  const profiles = useMemo(() => loadProfiles(), []);
  const [title, setTitle] = useState("");
  const [level, setLevel] = useState("");
  const [profileId, setProfileId] = useState(profiles.find((p) => p.id === "school-maths")?.id ?? profiles[0]?.id ?? "");
  const [text, setText] = useState("");
  const [override, setOverride] = useState<PackTier | undefined>();
  const [phase, setPhase] = useState<Phase>({ status: "idle" });
  const [lastTrace, setLastTrace] = useState<Trace | null>(null);
  const abort = useRef<AbortController | null>(null);
  // Leaving the screen stops a build in progress: it must not finish later and pull the person to its pack.
  useEffect(() => () => abort.current?.abort(), []);

  const decision = routePackBuild({
    chars: text.trim().length,
    pieces: splitIntoPieces(text, DEVICE_PIECE_CHARS, Number.POSITIVE_INFINITY).length,
    nonEnglish: looksNonEnglish(text),
    hasPdf: false,
    deviceReady: runtime.device === "ready",
    online: runtime.online,
    override,
  });
  const other: PackTier = decision.tier === "device" ? "cloud" : "device";
  const busy = phase.status === "building";
  const blocked = !text.trim() || !title.trim() || (decision.tier === "cloud" && decision.waitsForConnection);

  async function save(pack: Pack) {
    const repo = getPackRepository();
    const version = ((await repo.get(workspace.id, pack.id))?.version ?? 0) + 1;
    await repo.save(workspace.id, pack, { origin: "local", version });
    notifyPacksChanged();
    announce("Your pack is ready.");
    navigate(`/w/${workspace.id}/packs/${pack.id}`);
  }

  async function build() {
    const kernel = getKernel();
    if (!kernel) return setPhase({ status: "error", message: "Firebase is not configured, so there is no model to call." });
    const controller = new AbortController();
    abort.current = controller;
    const profile = profiles.find((p) => p.id === profileId) ?? profiles[0];
    if (!profile) return setPhase({ status: "error", message: "No subject profile is available." });
    setLastTrace(null);
    setPhase({ status: "building", progress: null, tier: decision.tier });
    try {
      if (decision.tier === "device") {
        const result = await buildDevicePack(
          { title: title.trim(), text, subjectProfile: profile.id, level: level.trim() || "General" },
          { kernel, prompts: loadDevicePrompts(), signal: controller.signal, onProgress: (progress) => setPhase({ status: "building", progress, tier: "device" }) },
        );
        setLastTrace(result.runs.at(-1)?.trace ?? null);
        if (result.flags.length > 0) toast.message("Your pack is ready, with some gaps", { description: result.flags.map((f) => f.message).join(" ") });
        await save(result.pack);
      } else {
        const builder = createPackBuilder({ kernel, prompts: loadPromptSet() });
        const outcome = await builder.start({
          sources: [{ kind: "text", id: "notes", title: title.trim(), text }],
          signal: controller.signal,
          options: { title: title.trim(), profile, level: level.trim() || "General", language: "English", tier: "standard", steps: { diagrams: true, verify: true } },
        });
        if (!outcome.built) throw new Error(outcome.status === "paused" ? "The build paused. Check your connection and try again." : "The cloud build didn't finish. Try again.");
        await save(outcome.built.pack);
      }
    } catch (error) {
      if (controller.signal.aborted) setPhase({ status: "idle" });
      else setPhase({ status: "error", message: messageFor(error) });
    } finally {
      abort.current = null;
    }
  }

  const progress = phase.status === "building" ? phase.progress : null;

  return (
    <Page width="reader">
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbPage>Add your own notes</BreadcrumbPage>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>New pack</BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <PageHead title="Add your own notes" sub="Paste your notes and get a pack to study. Short notes are turned into a pack on this device; longer ones use the cloud." />

      <Card className="py-0">
        <CardContent className="space-y-4 p-5">
          <Field>
            <FieldLabel htmlFor="notes-title">Pack title</FieldLabel>
            <Input id="notes-title" value={title} onChange={(e) => setTitle(e.target.value)} disabled={busy} placeholder="Osmosis" />
          </Field>
          <div className="grid grid-cols-1 gap-4 @min-[560px]/stage:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="notes-level">Level</FieldLabel>
              <Input id="notes-level" value={level} onChange={(e) => setLevel(e.target.value)} disabled={busy} placeholder="Grade 8" />
            </Field>
            <Field>
              <FieldLabel htmlFor="notes-profile">Subject</FieldLabel>
              <select
                id="notes-profile"
                value={profileId}
                onChange={(e) => setProfileId(e.target.value)}
                disabled={busy}
                className="h-9 w-full rounded-md border bg-transparent px-3 text-body pointer-coarse:h-11"
              >
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field>
            <FieldLabel htmlFor="notes-text">Your notes</FieldLabel>
            <Textarea id="notes-text" value={text} onChange={(e) => setText(e.target.value)} disabled={busy} className="min-h-48" placeholder="Paste or type your notes here." />
          </Field>
        </CardContent>
      </Card>

      <Alert variant={decision.tier === "device" ? "info" : "default"}>
        <AlertTitle>{decision.tier === "device" ? "This will be built on this device" : "This will be built in the cloud"}</AlertTitle>
        <AlertDescription className="space-y-1 text-foreground">
          <p>{REASON_TEXT[decision.reason]}</p>
          {decision.limits.map((limit) => (
            <p key={limit}>{limit}</p>
          ))}
          {decision.waitsForConnection && <p>Building in the cloud needs the internet. Your notes stay here until you're back online.</p>}
          {decision.canOverride && !busy && (
            <Button variant="link" className="h-auto p-0" onClick={() => setOverride(other)}>
              {other === "cloud" ? "Build in the cloud instead" : "Build on this device instead"}
            </Button>
          )}
        </AlertDescription>
      </Alert>

      {import.meta.env.DEV && (
        <p className="text-caption text-muted-foreground">
          Have a PDF? Use the <Link to={`/w/${workspace.id}/dev/pack-builder`} className="underline">Pack Builder lab</Link> (development only).
        </p>
      )}

      {busy && (
        <div role="status" aria-live="polite" className="space-y-2">
          <Progress value={progress ? Math.round((progress.done / Math.max(1, progress.total)) * 100) : 0} tone="device" aria-label="Building your pack" />
          <p className="text-body">{progress?.label ?? (phase.tier === "device" ? "Starting on this device…" : "Asking the cloud…")}</p>
        </div>
      )}
      {phase.status === "error" && (
        <Alert variant="destructive" role="alert">
          <AlertTitle>The pack wasn't built</AlertTitle>
          <AlertDescription>{phase.message}</AlertDescription>
        </Alert>
      )}

      <div className="flex flex-wrap items-center gap-3">
        {busy ? (
          <Button variant="secondary" onClick={() => abort.current?.abort()} className="pointer-coarse:h-11">
            Stop
          </Button>
        ) : (
          <Button size="lg" onClick={() => void build()} disabled={blocked} className="pointer-coarse:h-11">
            Build pack
          </Button>
        )}
        {!busy && <RunHint target={decision.tier} />}
        {lastTrace && <RunBadge target={lastTrace.target} trace={lastTrace} />}
      </div>
    </Page>
  );
}
