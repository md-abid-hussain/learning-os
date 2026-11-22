import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { PolicyNotice } from "@/components/PolicyNotice";
import { toast } from "sonner";
import { useNavigate, useSearchParams } from "react-router";
import { FileText, Image as ImageIcon, X } from "lucide-react";
import { KernelError, type Trace } from "@learning-os/kernel";
import {
  ANSWER_STYLES,
  ANSWER_STYLE_LABELS,
  buildDevicePack,
  devicePackId,
  DEVICE_PIECE_CHARS,
  DeviceBuildError,
  LEVELS,
  looksNonEnglish,
  PROFILE_FOR_STYLE,
  previousFromPack,
  resolveBuildProfile,
  routePackBuild,
  splitIntoPieces,
  styleOfProfile,
  suggestAnswerStyle,
  type AnswerStyle,
  type DeviceProgress,
  type PackTier,
  type SourceInput,
  type TierDecision,
} from "@learning-os/pack-builder";
import { getKernel, useRuntime } from "@/ai/runtime";
import { loadDevicePrompts, loadProfiles } from "@/ai/packBuilderData";
import { deleteJob, listJobs, loadJob, loadSources, saveJob, saveSources, type BuilderJob } from "@/ai/buildStore";
import { RunBadge, RunHint } from "@/components/ai/RunBadge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Breadcrumb, BreadcrumbItem, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Textarea } from "@/components/ui/textarea";
import { Spinner } from "@/components/ui/spinner";
import { announce } from "@/lib/live";
import { useTitle } from "@/lib/useTitle";
import { buildPath, reviewPath } from "@/builder/paths";
import { startBuild, saveDraftPack } from "@/builder/runner";
import { getPackRepository } from "@/packs/store";
import { canBuild, classifyFile, FILE_ERRORS, MAX_PDF_PAGES, needsCloudReading, newPackId, pastedText, pasteRow, readImage, type SourceRow } from "@/builder/sources";
import { useWorkspace } from "@/shell/WorkspaceContext";
import { packBase } from "@/study/paths";
import { Page, PageHead } from "../Page";

/** What the person is told about where the build will run and why. */
const REASON_TEXT: Record<TierDecision["reason"], string> = {
  "fits-on-device": "Your notes are short enough to turn into a pack on this device.",
  "offline-on-device": "You're offline, so the pack is built on this device.",
  "too-large": "Your material is longer than this device builds in one go, so the cloud builds the pack.",
  pdf: "PDFs and photos are read by the cloud.",
  "non-english": "On-device answers are in English, so the cloud builds this one.",
  "no-local-model": "This device has no on-device model ready, so the cloud builds the pack.",
  chosen: "You chose where to build it.",
};

const messageFor = (error: unknown): string => {
  if (error instanceof KernelError) {
    if (error.code === "NEEDS_CLOUD_BUT_DEVICE_ONLY") return "Your workspace keeps AI on the device, so this can't be built in the cloud. Paste notes to build on this device instead.";
    if (error.code === "NEEDS_LOCAL_MODEL") return "The on-device model isn't ready. Set it up from This device, or build in the cloud.";
    if (error.code === "TOO_LARGE_FOR_DEVICE") return "A part of your notes is too long for this device. Try shorter notes, or build in the cloud.";
    return "This couldn't run here. Try again, or build in the cloud.";
  }
  if (error instanceof DeviceBuildError) return error.message;
  return error instanceof Error && error.message ? error.message : "Something went wrong while building the pack.";
};

type Phase = { status: "idle" } | { status: "starting" } | { status: "building"; progress: DeviceProgress | null } | { status: "error"; message: string };

const LANGUAGES = ["English", "Hindi", "Spanish", "French", "German", "Arabic", "Portuguese", "Other"];
const typeTag = { pdf: "PDF", image: "IMG", text: "TXT" } as const;

/**
 * New pack (S2.1): add the material (PDFs, photos of notes, pasted text), name the pack, say what subject it is (free text, with an optional level) and
 * what to include; the answer style is worked out from the material and can be changed, and build. Short pasted notes are built on this device by the on-device model alone; a PDF, photos or
 * larger material goes to the cloud pipeline, which runs in the background and shows its steps on the progress screen
 * (S2.2). The choice is `routePackBuild`'s and the person can override it. "Save draft" keeps the form and the sources
 * on this device.
 */
export function NewPack() {
  const { workspace, kind, personalId } = useWorkspace();
  const personalStart = workspace.id === personalId && kind === "learner";
  useTitle(personalStart ? "Add your own notes" : "New pack");
  const runtime = useRuntime();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const draftId = params.get("draft");
  const profiles = useMemo(() => loadProfiles(), []);
  const profileMap = useMemo(() => Object.fromEntries(profiles.map((p) => [p.id, p])), [profiles]);

  const [title, setTitle] = useState("");
  const [subject, setSubject] = useState("");
  const [level, setLevel] = useState("");
  const [language, setLanguage] = useState("English");
  // The answer style is worked out from the material until the person picks one themselves.
  const [chosenStyle, setChosenStyle] = useState<AnswerStyle | null>(null);
  const [styleOpen, setStyleOpen] = useState(false);
  const [diagrams, setDiagrams] = useState(true);
  const [verify, setVerify] = useState(true);
  const [files, setFiles] = useState<SourceRow[]>([]);
  const [showPaste, setShowPaste] = useState(false);
  const [text, setText] = useState("");
  const [override, setOverride] = useState<PackTier | undefined>();
  const [phase, setPhase] = useState<Phase>({ status: "idle" });
  const [lastTrace, setLastTrace] = useState<Trace | null>(null);
  const [dragging, setDragging] = useState(false);
  const abort = useRef<AbortController | null>(null);
  /** Set before a build is saved, so the offline draft timer cannot write kind "draft" over kind "build". */
  const building = useRef(false);
  const picker = useRef<HTMLInputElement>(null);
  const id = useRef(draftId ?? "");
  // Leaving the screen stops an on-device build in progress: it must not finish later and pull the person to its pack.
  useEffect(() => () => abort.current?.abort(), []);

  // A saved draft opens with its form and sources back.
  useEffect(() => {
    if (!draftId) return;
    let live = true;
    void (async () => {
      const [job, sources] = await Promise.all([loadJob(draftId), loadSources(draftId)]);
      if (!live || !job || job.workspaceId !== workspace.id) return;
      setTitle(job.title);
      setSubject(job.subject ?? "");
      setLevel((LEVELS as readonly string[]).includes(job.level) ? job.level : "");
      setLanguage(job.language);
      setChosenStyle(styleOfProfile(job.profileId));
      setDiagrams(job.steps.diagrams);
      setVerify(job.steps.verify);
      const rows: SourceRow[] = [];
      for (const source of sources ?? []) {
        if (source.kind === "text" && source.id === "pasted") {
          setText(source.text);
          setShowPaste(true);
        } else rows.push({ id: source.id, kind: source.kind === "pdf" ? "pdf" : source.kind === "pages" ? "image" : "text", name: source.title ?? source.id, status: "ready", meta: "Saved with the draft · Ready", source });
      }
      setFiles(rows);
    })().catch(() => undefined);
    return () => {
      live = false;
    };
  }, [draftId, workspace.id]);

  const paste = useMemo(() => pasteRow(text), [text]);
  const rows = useMemo(() => [...files, ...(paste ? [paste] : [])], [files, paste]);
  const hasReading = rows.some((r) => r.status === "reading");

  const notes = pastedText(rows);
  const material = `${subject} ${title} ${notes}`;
  const profile = useMemo(() => (profiles.length ? resolveBuildProfile(profileMap, material, chosenStyle) : undefined), [profileMap, profiles.length, material, chosenStyle]);
  const style: AnswerStyle = chosenStyle ?? (profile ? styleOfProfile(profile.id) : "facts");
  const detectedStyle = useMemo(() => suggestAnswerStyle(profileMap, material), [profileMap, material]);
  const suggested = chosenStyle === null ? detectedStyle ?? null : null;
  const profileId = profile?.id ?? PROFILE_FOR_STYLE[style];
  const decision = routePackBuild({
    chars: notes.length,
    pieces: splitIntoPieces(notes, DEVICE_PIECE_CHARS, Number.POSITIVE_INFINITY).length,
    nonEnglish: looksNonEnglish(notes) || language !== "English",
    hasPdf: needsCloudReading(rows),
    deviceReady: runtime.device === "ready",
    online: runtime.online,
    override,
  });
  const other: PackTier = decision.tier === "device" ? "cloud" : "device";
  const busy = phase.status === "starting" || phase.status === "building";
  // The on-device build reads only pasted text; with nothing else added, an override to the device needs notes to read.
  const ready = canBuild(rows) && title.trim() !== "" && !hasReading && (decision.tier === "cloud" || notes.trim() !== "");
  const offlineCloud = decision.tier === "cloud" && decision.waitsForConnection;

  async function addFiles(list: FileList | File[]) {
    const incoming = Array.from(list);
    if (incoming.length === 0) return;
    const fresh: SourceRow[] = incoming.map((file, index) => {
      const kind = classifyFile(file);
      const rowId = `f${Date.now().toString(36)}${index}`;
      if (typeof kind === "object") return { id: rowId, kind: "pdf", name: file.name, status: "error", meta: "", error: kind.unsupported };
      return { id: rowId, kind, name: file.name, status: "reading", meta: "Reading…" };
    });
    setFiles((current) => [...current, ...fresh]);
    announce(`Reading ${incoming.length} ${incoming.length === 1 ? "file" : "files"}.`);
    await Promise.all(
      incoming.map(async (file, index) => {
        const row = fresh[index]!;
        if (row.status === "error") return;
        try {
          if (row.kind === "pdf") {
            const { readPdf } = await import("@/lib/pdf");
            const reading = await readPdf(file, { id: row.id, maxPages: MAX_PDF_PAGES });
            const cut = reading.truncatedFrom ? ` · first ${reading.pages} of ${reading.truncatedFrom} pages` : "";
            patch(row.id, { status: "ready", meta: `${reading.pages} ${reading.pages === 1 ? "page" : "pages"}${cut} · Ready`, source: reading.source });
          } else {
            patch(row.id, { status: "ready", meta: "Photo of notes · Ready", source: await readImage(file, row.id) });
          }
        } catch {
          patch(row.id, { status: "error", meta: "", error: FILE_ERRORS.unreadable });
        }
      }),
    );
  }
  const patch = (rowId: string, change: Partial<SourceRow>) => setFiles((current) => current.map((r) => (r.id === rowId ? { ...r, ...change } : r)));
  const remove = (rowId: string) => setFiles((current) => current.filter((r) => r.id !== rowId));

  function onPick(event: ChangeEvent<HTMLInputElement>) {
    if (event.target.files) void addFiles(event.target.files);
    event.target.value = "";
  }

  const job = (): BuilderJob => ({
    id: id.current || (id.current = newPackId(title)),
    workspaceId: workspace.id,
    kind: "draft",
    title: title.trim(),
    profileId,
    ...(subject.trim() ? { subject: subject.trim() } : {}),
    level: level || "General",
    language,
    tier: "standard",
    steps: { diagrams, verify },
    createdAt: Date.now(),
    updatedAt: Date.now(),
  });
  const sourcesOf = (): SourceInput[] => rows.flatMap((r) => (r.source ? [r.source] : []));

  // The offline notice says the sources are already on this device, so a titled pack with sources is saved as a draft.
  useEffect(() => {
    if (!offlineCloud || busy || !title.trim() || sourcesOf().length === 0) return;
    const handle = window.setTimeout(() => {
      if (building.current) return;
      const next = job();
      void saveSources(next.id, sourcesOf())
        .then(() => (building.current ? undefined : saveJob({ ...next, kind: "draft" })))
        .catch(() => setPhase({ status: "error", message: "The sources couldn't be saved on this device. Free some space and try again." }));
    }, 400);
    return () => window.clearTimeout(handle);
  }, [offlineCloud, busy, title, rows, subject, level, language, profileId, diagrams, verify, workspace.id]);

  async function saveDraft() {
    if (!title.trim()) return setPhase({ status: "error", message: "Give the pack a title first." });
    try {
      const existing = (await listJobs(workspace.id)).find((j) => j.id === id.current);
      await saveSources(job().id, sourcesOf());
      await saveJob({ ...job(), ...(existing ? { createdAt: existing.createdAt } : {}) });
      toast("Draft saved");
      announce("Draft saved");
      navigate(`/w/${workspace.id}/library`);
    } catch {
      setPhase({ status: "error", message: "The draft couldn't be saved on this device. Free some space and try again." });
    }
  }

  async function build() {
    if (!ready || !profile) return;
    building.current = true;
    setPhase({ status: "starting" });
    setLastTrace(null);
    if (decision.tier === "cloud") {
      const next = job();
      const sources = sourcesOf();
      try {
        // The progress page reads this job as soon as it opens, so the save has to finish before navigation.
        await saveSources(next.id, sources);
        await saveJob({ ...next, kind: "build" });
      } catch {
        building.current = false;
        setPhase({ status: "error", message: "The sources couldn't be saved on this device. Free some space and try again." });
        return;
      }
      // The build keeps going if the teacher leaves; the progress screen shows it.
      void startBuild(next, sources);
      navigate(buildPath(workspace.id, next.id));
      return;
    }
    const kernel = getKernel();
    if (!kernel) return setPhase({ status: "error", message: "Firebase is not configured, so there is no model to call." });
    const packId = devicePackId(title.trim(), notes);
    let previous: ReturnType<typeof previousFromPack> | undefined;
    try {
      const stored = await getPackRepository().get(workspace.id, packId);
      previous = stored ? previousFromPack(stored.pack) : undefined;
    } catch {
      building.current = false;
      setPhase({ status: "error", message: "The pack already on this device couldn't be read, so the build didn't start." });
      return;
    }
    const controller = new AbortController();
    abort.current = controller;
    setPhase({ status: "building", progress: null });
    try {
      const result = await buildDevicePack(
        { title: title.trim(), text: notes, subjectProfile: profile.id, ...(subject.trim() ? { subject: subject.trim() } : {}), level: level || "General", ...(previous ? { previous } : {}) },
        { kernel, prompts: loadDevicePrompts(), signal: controller.signal, onProgress: (progress) => setPhase({ status: "building", progress }) },
      );
      setLastTrace(result.runs.at(-1)?.trace ?? null);
      if (result.flags.length > 0) toast.message("Your pack is ready, with some gaps", { description: result.flags.map((f) => f.message).join(" ") });
      await saveDraftPack(workspace.id, result.pack);
      if (id.current) await deleteJob(id.current).catch(() => undefined);
      announce("Your pack is ready.");
      // A person studying their own notes goes straight to the pack; a teacher reviews it first.
      navigate(personalStart ? packBase(workspace.id, result.pack.id) : reviewPath(workspace.id, result.pack.id));
    } catch (error) {
      building.current = false;
      setPhase(controller.signal.aborted ? { status: "idle" } : { status: "error", message: messageFor(error) });
    } finally {
      abort.current = null;
    }
  }

  const progress = phase.status === "building" ? phase.progress : null;
  const sourceCount = rows.length;

  return (
    <Page width="reader">
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>Pack Builder</BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>{personalStart ? "Add your own notes" : "New pack"}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <PageHead
        title={personalStart ? "Add your own notes" : "New pack"}
        sub={
          personalStart
            ? "Paste your notes, add a PDF or photos of them, and get a pack to study. Short notes are turned into a pack on this device."
            : "Add the material you teach from. The cloud builds the pack once; your learners then study it on their devices."
        }
      />
      <PolicyNotice where="build" />

      <Card className="py-0">
        <CardContent className="space-y-4 p-5">
          <Field>
            <FieldLabel htmlFor="np-title">Pack title</FieldLabel>
            <Input id="np-title" value={title} onChange={(e) => setTitle(e.target.value)} disabled={busy} placeholder="Linear equations" />
          </Field>
          <Field>
            <FieldLabel htmlFor="np-subject">Subject</FieldLabel>
            <Input id="np-subject" value={subject} onChange={(e) => setSubject(e.target.value)} disabled={busy} maxLength={80} placeholder="Contract law, Spring Boot, Class 10 chemistry" />
          </Field>
          <div className="grid grid-cols-1 gap-4 @min-[560px]/stage:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="np-level">Level (optional)</FieldLabel>
              <select id="np-level" value={level} onChange={(e) => setLevel(e.target.value)} disabled={busy} className="h-9 w-full rounded-md border bg-transparent px-3 text-body pointer-coarse:h-11">
                <option value="">Not specified</option>
                {LEVELS.map((l) => (
                  <option key={l}>{l}</option>
                ))}
              </select>
            </Field>
            <Field>
              <FieldLabel htmlFor="np-language">Language</FieldLabel>
              <select id="np-language" value={language} onChange={(e) => setLanguage(e.target.value)} disabled={busy} className="h-9 w-full rounded-md border bg-transparent px-3 text-body pointer-coarse:h-11">
                {LANGUAGES.map((l) => (
                  <option key={l}>{l}</option>
                ))}
              </select>
            </Field>
          </div>
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span id="np-style-label" className="text-body font-medium">
                Answer style
              </span>
              <Button id="np-style-toggle" type="button" variant="secondary" size="sm" aria-expanded={styleOpen} aria-controls="np-style-options" aria-labelledby="np-style-label np-style-current" aria-describedby="np-style-note" onClick={() => setStyleOpen((v) => !v)} disabled={busy} className="rounded-full pointer-coarse:h-11">
                <span id="np-style-current">{ANSWER_STYLE_LABELS[style]}</span>
              </Button>
              <span id="np-style-note" className="text-caption text-muted-foreground">
                {chosenStyle ? "Chosen by you" : suggested ? "Detected from your material. Tap to change." : "Change it if your answers look different."}
              </span>
            </div>
            {styleOpen && (
              <div id="np-style-options" role="radiogroup" aria-labelledby="np-style-label" className="flex flex-wrap gap-2">
                {ANSWER_STYLES.map((option) => (
                  <Button
                    key={option}
                    type="button"
                    role="radio"
                    aria-checked={option === style}
                    variant={option === style ? "default" : "outline"}
                    size="sm"
                    className="rounded-full pointer-coarse:h-11"
                    onClick={() => {
                      setChosenStyle(option);
                      setStyleOpen(false);
                      setTimeout(() => document.getElementById("np-style-toggle")?.focus(), 0);
                    }}
                  >
                    {ANSWER_STYLE_LABELS[option]}
                  </Button>
                ))}
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      <section aria-labelledby="np-sources" className="space-y-3">
        <h2 id="np-sources" className="font-display text-title-s font-semibold">
          Sources
        </h2>
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void addFiles(e.dataTransfer.files);
          }}
          className={`rounded-lg border-2 border-dashed p-6 text-center forced-colors:border-[ButtonText] ${dragging ? "border-primary bg-accent" : "bg-card"}`}
        >
          <p className="font-medium">{dragging ? "Drop to add files" : "Drop files here"}</p>
          <p className="text-body text-muted-foreground">{dragging ? "They stay on this device. Their content is sent once to build the pack." : "PDFs, photos of notes, or paste text"}</p>
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            <input ref={picker} type="file" multiple accept="application/pdf,image/*" onChange={onPick} className="sr-only" tabIndex={-1} aria-hidden />
            <Button type="button" onClick={() => picker.current?.click()} disabled={busy} className="pointer-coarse:h-11">
              Choose files
            </Button>
            <Button type="button" variant="ghost" onClick={() => setShowPaste((v) => !v)} aria-expanded={showPaste} disabled={busy} className="pointer-coarse:h-11">
              Paste text
            </Button>
          </div>
        </div>

        {showPaste && (
          <Field>
            <FieldLabel htmlFor="np-text">Pasted text</FieldLabel>
            <Textarea id="np-text" value={text} onChange={(e) => setText(e.target.value)} disabled={busy} className="min-h-48" placeholder="Paste or type your notes here." />
          </Field>
        )}

        {rows.length > 0 ? (
          <ul className="divide-y rounded-lg border bg-card" aria-label="Added sources">
            {rows.map((row) => (
              <li key={row.id} className={`flex items-start gap-3 p-3 ${row.status === "error" ? "text-destructive" : ""}`}>
                {row.kind === "image" ? <ImageIcon aria-hidden className="mt-0.5 size-4 shrink-0" /> : <FileText aria-hidden className="mt-0.5 size-4 shrink-0" />}
                <div className="min-w-0 flex-1">
                  <p className="break-words text-body">
                    <span className="mr-2 font-mono text-caption text-muted-foreground">{typeTag[row.kind]}</span>
                    {row.name}
                  </p>
                  <p id={`np-meta-${row.id}`} className={`text-caption ${row.status === "error" ? "" : "text-muted-foreground"}`}>
                    {row.status === "error" ? row.error : row.meta}
                  </p>
                </div>
                {row.id !== "pasted" ? (
                  <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${row.name}`} aria-describedby={`np-meta-${row.id}`} onClick={() => remove(row.id)} disabled={busy} className="pointer-coarse:size-11">
                    <X aria-hidden />
                  </Button>
                ) : (
                  <Button type="button" variant="ghost" size="icon" aria-label="Clear pasted text" onClick={() => setText("")} disabled={busy} className="pointer-coarse:size-11">
                    <X aria-hidden />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-body text-muted-foreground">Add at least one source to build.</p>
        )}
      </section>

      <fieldset className="space-y-2">
        <legend className="font-display text-title-s font-semibold">What to include</legend>
        <Include
          label="Explanations at three levels"
          sub="Simple, standard and deep"
          checked={decision.tier !== "device"}
          disabled
          note={decision.tier === "device" ? "On this device the deeper explanation repeats the standard one." : undefined}
        />
        <Include label="Questions, hints and rubrics" sub="Hints never give the final answer" checked disabled />
        <Include label="Diagrams" sub="Drawn as clean line art" checked={diagrams} onChange={setDiagrams} disabled={busy || decision.tier === "device"} note={decision.tier === "device" ? "Not drawn when built on this device." : undefined} />
        <Include label="Check numeric answer keys" sub="Runs the maths to confirm each answer" checked={verify} onChange={setVerify} disabled={busy || decision.tier === "device"} note={decision.tier === "device" ? "Not checked when built on this device." : undefined} />
        <Include label="Audio lessons" sub="Not available yet" checked={false} disabled />
        <Include label="Check facts and add references" sub="Not available yet" checked={false} disabled />
      </fieldset>

      {sourceCount > 0 && (
        <Alert variant={decision.tier === "device" ? "info" : "default"}>
          <AlertTitle>{decision.tier === "device" ? "This will be built on this device" : "This will be built in the cloud"}</AlertTitle>
          <AlertDescription className="space-y-1 text-foreground">
            <p>{REASON_TEXT[decision.reason]}</p>
            {decision.limits.map((limit) => (
              <p key={limit}>{limit}</p>
            ))}
            {decision.canOverride && !busy && (
              <Button variant="link" className="h-auto p-0" onClick={() => setOverride(other)}>
                {other === "cloud" ? "Build in the cloud instead" : "Build on this device instead"}
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}

      {offlineCloud && (
        <Alert variant="neutral" role="status">
          <AlertTitle>Building a pack needs the internet</AlertTitle>
          <AlertDescription className="text-foreground">Your sources are saved here. Start the build now and it runs when you're back online.</AlertDescription>
        </Alert>
      )}

      {busy && (
        <div role="status" aria-live="polite" className="space-y-2">
          <Progress value={progress ? Math.round((progress.done / Math.max(1, progress.total)) * 100) : 0} tone="device" aria-label="Building your pack" />
          <p className="text-body">{progress?.label ?? (phase.status === "starting" ? "Starting…" : "Starting on this device…")}</p>
        </div>
      )}
      {phase.status === "error" && (
        <Alert variant="destructive" role="alert">
          <AlertTitle>The pack wasn't built</AlertTitle>
          <AlertDescription>{phase.message}</AlertDescription>
        </Alert>
      )}

      <Card className="py-0">
        <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="min-w-0">
            <p className="font-medium">Ready to build</p>
            <p className="text-body text-muted-foreground">
              {sourceCount} {sourceCount === 1 ? "source" : "sources"}.{" "}
              {decision.tier === "cloud" ? "Building uses the cloud once. You can leave this page; the build keeps going." : "Building runs on this device."}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {busy && phase.status === "building" ? (
              <Button variant="secondary" onClick={() => abort.current?.abort()} className="pointer-coarse:h-11">
                Stop
              </Button>
            ) : (
              <>
                <Button variant="ghost" onClick={() => void saveDraft()} disabled={busy} className="pointer-coarse:h-11">
                  Save draft
                </Button>
                <RunHint target={decision.tier} />
                <Button size="lg" onClick={() => void build()} disabled={!ready || busy} aria-describedby="np-build-hint" className="pointer-coarse:h-11">
                  {phase.status === "starting" && <Spinner aria-hidden />}
                  {offlineCloud ? "Build when online" : "Build pack"}
                </Button>
              </>
            )}
            {lastTrace && <RunBadge target={lastTrace.target} trace={lastTrace} />}
          </div>
        </CardContent>
      </Card>
      <p id="np-build-hint" className="sr-only">
        {ready ? "" : "Add a title and at least one source that has finished reading, with no file in error."}
      </p>
    </Page>
  );
}

function Include({ label, sub, checked, disabled, onChange, note }: { label: string; sub: string; checked: boolean; disabled?: boolean; onChange?: (value: boolean) => void; note?: string }) {
  return (
    <label className="flex items-start gap-3 rounded-lg border bg-card p-3 pointer-coarse:min-h-11">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange?.(e.target.checked)} className="mt-1 size-4" />
      <span>
        <span className="block text-body font-medium">{label}</span>
        <span className="block text-caption text-muted-foreground">{note ?? sub}</span>
      </span>
    </label>
  );
}
