import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ANSWER_STYLES, ANSWER_STYLE_LABELS, PROFILE_FOR_STYLE, styleOfProfile, type AnswerStyle, buildReport, createPackBuilder, type BuildOutcome, type BuildReport, type PackBuilder, type SourceInput, type StepStatus } from "@learning-os/pack-builder";
import type { Pack } from "@learning-os/schema";
import { getKernel, getModelRoutes, useRuntime } from "@/ai/runtime";
import { loadProfiles, loadPromptSet } from "@/ai/packBuilderData";
import { indexedDbCheckpointStore, loadSources, saveSources } from "@/ai/buildStore";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Field, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/auth/AuthProvider";
import { creditsProjectId } from "@/firebase";
import { messageFor, publishToWorkspace } from "@/packs/cloud";
import { getPackRepository } from "@/packs/store";
import { useWorkspace } from "@/shell/WorkspaceContext";
import { readPdf } from "@/lib/pdf";
import { useTitle } from "@/lib/useTitle";
import { Page, PageHead } from "@/pages/Page";

/** pdf.js and a Pack Builder request both have limits; this keeps one build to a size a real model can take in one sitting. */
const MAX_PDF_PAGES = 60;

const STEP_LABEL: Record<string, string> = {
  ingest: "Reading",
  outline: "Outlining",
  sections: "Writing sections",
  diagrams: "Drawing diagrams",
  verify: "Checking numeric answers",
  assemble: "Assembling the pack",
};
const STATUS_VARIANT: Record<StepStatus, "success" | "info" | "queued" | "danger" | "neutral"> = {
  done: "success",
  running: "info",
  paused: "queued",
  failed: "danger",
  skipped: "neutral",
  pending: "neutral",
};

function download(filename: string, value: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }));
  const link = Object.assign(document.createElement("a"), { href: url, download: filename });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * Developer-only: run a real Pack Builder build on a PDF or pasted text, watch the steps, preview the pack, resume after a
 * reload, and download the pack and the build report as files. It is a tool for the team, not a customer screen.
 */
export function PackBuilderLab() {
  useTitle("Pack Builder lab");
  const runtime = useRuntime();
  const profiles = useMemo(() => loadProfiles(), []);
  const prompts = useMemo(() => loadPromptSet(), []);
  const routes = getModelRoutes();

  const [input, setInput] = useState<"pdf" | "text">("pdf");
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState("");
  const [title, setTitle] = useState("");
  const [profileId, setProfileId] = useState(profiles[0]?.id ?? "");
  const [subject, setSubject] = useState("");
  const [level, setLevel] = useState("Introductory");
  const [language, setLanguage] = useState("en");
  const [tier, setTier] = useState<"standard" | "deep">("standard");
  const [diagrams, setDiagrams] = useState(true);
  const [verify, setVerify] = useState(true);

  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<BuildReport | null>(null);
  const [outcome, setOutcome] = useState<BuildOutcome | null>(null);
  const [saved, setSaved] = useState<{ buildId: string; title: string; status: string; updatedAt: number }[]>([]);
  const abort = useRef<AbortController | null>(null);
  const { user } = useAuth();
  const { workspace } = useWorkspace();
  const [publishing, setPublishing] = useState(false);
  const [published, setPublished] = useState<string | null>(null);
  const [publishError, setPublishError] = useState<string | null>(null);

  /** Save the built pack on this device, then write it to the current workspace as its next version. */
  async function publish(pack: Pack) {
    if (!user) return;
    setPublishing(true);
    setPublished(null);
    setPublishError(null);
    try {
      // Saved above any version already on this device, so the newest local copy is the one just built.
      const repo = getPackRepository();
      const version = ((await repo.get(workspace.id, pack.id))?.version ?? 0) + 1;
      await repo.save(workspace.id, pack, { origin: "local", version });
      const result = await publishToWorkspace(user.uid, workspace.id, pack.id, version);
      setPublished(`Published to ${workspace.name} as version ${result.version} (${result.chunks} ${result.chunks === 1 ? "chunk" : "chunks"}).`);
    } catch (e) {
      setPublishError(messageFor(e));
    } finally {
      setPublishing(false);
    }
  }

  const refreshSaved = useCallback(() => void indexedDbCheckpointStore.list().then(setSaved).catch(() => setSaved([])), []);
  useEffect(refreshSaved, [refreshSaved]);

  /** The model each class uses, with the project it runs on: this goes in the report so a build says what it ran on. */
  const modelNames = useMemo(() => {
    if (!routes) return {};
    return Object.fromEntries(
      Object.entries(routes).map(([modelClass, route]) => [
        modelClass,
        `${route.model} (${route.project === "credits" ? `credits project${creditsProjectId ? ` ${creditsProjectId}` : ""}` : "default project"}${route.fallbackFrom ? `, stands in for ${route.fallbackFrom}` : ""})`,
      ]),
    );
  }, [routes]);

  const deepFallsBack = Boolean(routes?.cloudDeep.fallbackFrom);

  async function execute(job: (builder: PackBuilder, signal: AbortSignal) => Promise<BuildOutcome>) {
    const kernel = getKernel();
    if (!kernel) return setError("Firebase is not configured, so there is no model to call.");
    setBusy(true);
    setError(null);
    setNote(null);
    const controller = new AbortController();
    abort.current = controller;
    const builder = createPackBuilder({
      kernel,
      prompts,
      store: indexedDbCheckpointStore,
      modelNames,
      onEvent: (event) => {
        if (event.type === "checkpoint") setReport(buildReport(event.state, modelNames));
      },
    });
    try {
      const result = await job(builder, controller.signal);
      setOutcome(result);
      setReport(result.report);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
      abort.current = null;
      refreshSaved();
    }
  }

  async function start() {
    setBusy(true);
    setError(null);
    let sources: SourceInput[];
    try {
      if (input === "pdf") {
        if (!file) throw new Error("Choose a PDF first.");
        setNote("Splitting the PDF into pages in your browser…");
        const reading = await readPdf(file, { id: "pdf", maxPages: MAX_PDF_PAGES });
        sources = [reading.source];
        setNote(
          `Read ${reading.pages} pages as ${reading.read === "text" ? "text" : "page images"}${reading.truncatedFrom ? ` (the PDF has ${reading.truncatedFrom}; only the first ${reading.pages} are used)` : ""}.`,
        );
      } else {
        if (!text.trim()) throw new Error("Paste some text first.");
        sources = [{ kind: "text", id: "pasted", title: title || "Pasted text", text }];
      }
    } catch (e) {
      setBusy(false);
      return setError(message(e));
    }
    const profile = profiles.find((p) => p.id === profileId);
    if (!profile) return setBusy(false);
    const buildId = crypto.randomUUID();
    await saveSources(buildId, sources);
    setBusy(false);
    setOutcome(null);
    setReport(null);
    await execute((builder, signal) =>
      builder.start({ sources, buildId, signal, options: { title: title || file?.name.replace(/\.pdf$/i, "") || "Untitled pack", profile, ...(subject.trim() ? { subject: subject.trim() } : {}), level, language, tier, steps: { diagrams, verify } } }),
    );
  }

  async function resume(buildId: string, retry?: "failed") {
    const sources = await loadSources(buildId);
    if (!sources) return setError("The sources for this build are no longer saved on this device, so it cannot continue.");
    setOutcome(null);
    await execute((builder, signal) => builder.resume(buildId, sources, { signal, retry }));
  }

  const pack = outcome?.built?.pack;
  const failedSections = report?.sections.filter((s) => s.status === "failed") ?? [];
  const resumableId = outcome && (outcome.status === "paused" || outcome.status === "failed") ? outcome.state.buildId : null;

  return (
    <Page>
      <PageHead title="Pack Builder lab" sub="Developer only. Build a real pack from a PDF or text, then download the pack and the report." />

      {routes && (
        <section aria-labelledby="pb-models" className="space-y-2">
          <h2 id="pb-models" className="font-display text-title-s font-semibold">
            Models and projects
          </h2>
          <div className="overflow-x-auto rounded-lg border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Class</TableHead>
                  <TableHead>Model</TableHead>
                  <TableHead>Project</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {Object.entries(routes).map(([modelClass, route]) => (
                  <TableRow key={modelClass}>
                    <TableCell className="font-mono text-caption">{modelClass}</TableCell>
                    <TableCell className="font-mono text-caption">{route.model}</TableCell>
                    <TableCell className="text-caption">
                      {route.project === "credits" ? `Credits project${creditsProjectId ? ` (${creditsProjectId})` : ""}` : "Default project"}
                      {route.fallbackFrom && ` · stands in for ${route.fallbackFrom}`}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {deepFallsBack && (
            <Alert variant="info">
              <AlertTitle>The deep tier will use the smart model</AlertTitle>
              <AlertDescription className="text-foreground">The credits project is not set up in this browser, so deep builds run on {routes.cloudDeep.model} on the default project.</AlertDescription>
            </Alert>
          )}
        </section>
      )}

      <Card className="py-0">
        <CardContent className="space-y-4 p-5">
          <FieldSet>
            <FieldLegend variant="label">Material</FieldLegend>
            <RadioGroup value={input} onValueChange={(v) => setInput(v as "pdf" | "text")} className="flex flex-wrap gap-x-6 gap-y-2">
              {(["pdf", "text"] as const).map((value) => (
                <div key={value} className="flex items-center gap-2 pointer-coarse:min-h-11">
                  <RadioGroupItem value={value} id={`pb-input-${value}`} />
                  <label htmlFor={`pb-input-${value}`} className="text-body">
                    {value === "pdf" ? "A PDF" : "Pasted text"}
                  </label>
                </div>
              ))}
            </RadioGroup>
          </FieldSet>
          {input === "pdf" ? (
            <Field>
              <FieldLabel htmlFor="pb-file">PDF (the first {MAX_PDF_PAGES} pages are used)</FieldLabel>
              <Input id="pb-file" type="file" accept="application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </Field>
          ) : (
            <Field>
              <FieldLabel htmlFor="pb-text">Text</FieldLabel>
              <Textarea id="pb-text" value={text} onChange={(e) => setText(e.target.value)} className="min-h-40" />
            </Field>
          )}

          <div className="grid gap-4 min-[600px]:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="pb-title">Pack title</FieldLabel>
              <Input id="pb-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={file?.name ?? "Untitled pack"} />
            </Field>
            <Field>
              <FieldLabel htmlFor="pb-profile">Answer style</FieldLabel>
              <select id="pb-profile" value={styleOfProfile(profileId)} onChange={(e) => setProfileId(PROFILE_FOR_STYLE[e.target.value as AnswerStyle])} className="h-9 rounded-md border bg-background px-3 text-body pointer-coarse:h-11">
                {ANSWER_STYLES.map((style) => (
                  <option key={style} value={style}>
                    {ANSWER_STYLE_LABELS[style]}
                  </option>
                ))}
              </select>
            </Field>
            <Field>
              <FieldLabel htmlFor="pb-subject">Subject</FieldLabel>
              <Input id="pb-subject" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Contract law" />
            </Field>
            <Field>
              <FieldLabel htmlFor="pb-level">Level</FieldLabel>
              <Input id="pb-level" value={level} onChange={(e) => setLevel(e.target.value)} />
            </Field>
            <Field>
              <FieldLabel htmlFor="pb-language">Language</FieldLabel>
              <Input id="pb-language" value={language} onChange={(e) => setLanguage(e.target.value)} />
            </Field>
          </div>

          <FieldSet>
            <FieldLegend variant="label">Model tier</FieldLegend>
            <RadioGroup value={tier} onValueChange={(v) => setTier(v as "standard" | "deep")} className="flex flex-wrap gap-x-6 gap-y-2">
              {(["standard", "deep"] as const).map((value) => (
                <div key={value} className="flex items-center gap-2 pointer-coarse:min-h-11">
                  <RadioGroupItem value={value} id={`pb-tier-${value}`} />
                  <label htmlFor={`pb-tier-${value}`} className="text-body">
                    {value === "standard" ? "Standard (smart model)" : "Deep (paid model, credits project)"}
                  </label>
                </div>
              ))}
            </RadioGroup>
          </FieldSet>

          <div className="flex flex-wrap gap-x-6 gap-y-2">
            <label className="flex items-center gap-2 text-body pointer-coarse:min-h-11">
              <input type="checkbox" checked={diagrams} onChange={(e) => setDiagrams(e.target.checked)} className="size-4" />
              Draw diagrams
            </label>
            <label className="flex items-center gap-2 text-body pointer-coarse:min-h-11">
              <input type="checkbox" checked={verify} onChange={(e) => setVerify(e.target.checked)} className="size-4" />
              Check numeric answers with code
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={() => void start()} disabled={busy} className="pointer-coarse:h-11">
              Start build
            </Button>
            {busy && (
              <Button variant="outline" onClick={() => abort.current?.abort()} className="pointer-coarse:h-11">
                Stop
              </Button>
            )}
            {busy && <Spinner aria-label="Building" />}
            {!runtime.online && <Badge variant="queued">Offline: a build pauses until you are back</Badge>}
          </div>
          {note && <p className="text-body text-muted-foreground">{note}</p>}
          {error && (
            <Alert variant="destructive" role="alert">
              <AlertTitle>Something went wrong</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      {report && (
        <section aria-labelledby="pb-progress" className="space-y-3">
          <h2 id="pb-progress" className="font-display text-title-s font-semibold">
            Build: {report.title}
          </h2>
          <ol className="space-y-2 rounded-lg border bg-card p-4" aria-live="polite">
            {report.steps.map((step) => (
              <li key={step.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <Badge variant={STATUS_VARIANT[step.status]}>{step.status}</Badge>
                <span className="text-body font-medium">{STEP_LABEL[step.id]}</span>
                {step.detail && <span className="text-caption text-muted-foreground">{step.detail}</span>}
                {step.error && <span className="text-caption text-destructive">{step.error}</span>}
              </li>
            ))}
          </ol>
          <p className="font-mono text-caption text-muted-foreground">
            status {report.status}
            {report.pauseReason ? ` (${report.pauseReason})` : ""} · {seconds(report.elapsedMs)} · {report.tokens.calls} calls ·{" "}
            {report.tokens.estimatedCalls > 0 ? "about " : ""}
            {report.tokens.inTokens} tokens in, {report.tokens.outTokens} out
            {report.tokens.estimatedCalls > 0 ? ` (${report.tokens.estimatedCalls} calls estimated: the SDK reported no counts)` : ""}
          </p>
          {report.models.length > 0 && (
            <ul className="font-mono text-caption text-muted-foreground">
              {report.models.map((m) => (
                <li key={m.modelClass}>
                  {m.name ?? m.modelClass}: {m.calls} calls
                </li>
              ))}
            </ul>
          )}

          {report.sections.length > 0 && (
            <div className="overflow-x-auto rounded-lg border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Concept</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Questions</TableHead>
                    <TableHead className="text-right">Tries</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {report.sections.map((s) => (
                    <TableRow key={s.conceptId}>
                      <TableCell>{s.title}</TableCell>
                      <TableCell>
                        <Badge variant={s.status === "done" ? "success" : s.status === "failed" ? "danger" : "neutral"}>{s.status}</Badge>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{s.questions}</TableCell>
                      <TableCell className="text-right tabular-nums">{s.attempts}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}

          {report.flags.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-body font-semibold">For the teacher to check ({report.flags.length})</h3>
              {report.flags.map((flag, i) => (
                <Alert key={`${flag.code}-${flag.targetId ?? i}`} variant={flag.severity === "error" ? "destructive" : flag.severity === "warning" ? "warning" : "info"}>
                  <AlertTitle className="font-mono text-caption">{flag.code}</AlertTitle>
                  <AlertDescription className="text-foreground">
                    {flag.message}
                    {flag.detail && <span className="mt-1 block font-mono text-caption text-muted-foreground">{JSON.stringify(flag.detail)}</span>}
                  </AlertDescription>
                </Alert>
              ))}
            </div>
          )}

          <div className="flex flex-wrap gap-3">
            {resumableId && (
              <Button onClick={() => void resume(resumableId)} disabled={busy} className="pointer-coarse:h-11">
                Resume
              </Button>
            )}
            {failedSections.length > 0 && outcome && (
              <Button variant="outline" onClick={() => void resume(outcome.state.buildId, "failed")} disabled={busy} className="pointer-coarse:h-11">
                Try the {failedSections.length} failed {failedSections.length === 1 ? "section" : "sections"} again
              </Button>
            )}
            {pack && (
              <Button onClick={() => void publish(pack)} disabled={publishing || busy} className="pointer-coarse:h-11">
                {publishing && <Spinner aria-hidden />}
                Publish to this workspace
              </Button>
            )}
            {pack && (
              <Button variant="outline" onClick={() => download(`${pack.id}.pack.json`, pack)} className="pointer-coarse:h-11">
                Download pack (.pack.json)
              </Button>
            )}
            <Button
              variant="outline"
              onClick={() => download(`${report.title.replace(/[^a-z0-9]+/gi, "-").toLowerCase() || "build"}.report.json`, { ...report, exportedAt: new Date().toISOString(), projects: routes })}
              className="pointer-coarse:h-11"
            >
              Download report (.json)
            </Button>
          </div>
        </section>
      )}

      <div role="status" className="text-body">
        {published && <p>{published}</p>}
        {publishError && <p className="text-destructive">{publishError}</p>}
      </div>

      {pack && <PackPreview pack={pack} checksum={outcome?.built?.checksum} />}

      {saved.length > 0 && (
        <section aria-labelledby="pb-saved" className="space-y-2">
          <h2 id="pb-saved" className="font-display text-title-s font-semibold">
            Saved builds on this device
          </h2>
          <ul className="divide-y rounded-lg border bg-card">
            {saved.map((s) => (
              <li key={s.buildId} className="flex flex-wrap items-center justify-between gap-3 p-3">
                <span className="text-body">
                  {s.title} <span className="text-caption text-muted-foreground">· {s.status} · {new Date(s.updatedAt).toLocaleString()}</span>
                </span>
                <Button variant="outline" size="sm" disabled={busy} onClick={() => void resume(s.buildId)} className="pointer-coarse:h-11">
                  Open and resume
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Page>
  );
}

/** A diagram as an image, so an SVG from a model is never inserted into the page as markup (an <img> runs no scripts). */
function DiagramView({ diagram }: { diagram: Pack["diagrams"][number] }) {
  if (diagram.format === "svg") {
    return <img alt={diagram.alt} src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(diagram.content)}`} className="max-h-64 rounded border bg-white p-2" />;
  }
  return (
    <figure>
      <pre className="overflow-x-auto rounded border bg-muted p-2 font-mono text-caption">{diagram.content}</pre>
      <figcaption className="text-caption text-muted-foreground">{diagram.alt} (Mermaid source; rendering comes with the study screens)</figcaption>
    </figure>
  );
}

function PackPreview({ pack, checksum }: { pack: Pack; checksum?: string }) {
  return (
    <section aria-labelledby="pb-preview" className="space-y-3">
      <h2 id="pb-preview" className="font-display text-title-s font-semibold">
        Pack preview
      </h2>
      <p className="font-mono text-caption text-muted-foreground">
        {pack.id} · {pack.concepts.length} concepts · {pack.questions.length} questions · {pack.workedExamples.length} worked examples · {pack.diagrams.length} diagrams
        {checksum ? ` · sha256 ${checksum.slice(0, 12)}…` : ""}
      </p>
      {pack.concepts.map((concept) => {
        const questions = pack.questions.filter((q) => q.conceptIds.includes(concept.id));
        const examples = pack.workedExamples.filter((w) => w.conceptIds.includes(concept.id));
        const diagrams = pack.diagrams.filter((d) => d.conceptId === concept.id);
        return (
          <details key={concept.id} className="rounded-lg border bg-card p-4">
            <summary className="cursor-pointer text-body font-semibold">
              {concept.title} <span className="font-normal text-muted-foreground">· {questions.length} questions</span>
            </summary>
            <div className="mt-3 space-y-3">
              <p className="text-body">{concept.summary}</p>
              {concept.prerequisites.length > 0 && <p className="text-caption text-muted-foreground">Needs: {concept.prerequisites.join(", ")}</p>}
              {(["simple", "standard", "deep"] as const).map((level) => (
                <div key={level}>
                  <h4 className="text-caption font-semibold uppercase text-muted-foreground">{level}</h4>
                  <p className="whitespace-pre-wrap text-body">{concept.explanations[level]}</p>
                </div>
              ))}
              {diagrams.map((d) => (
                <DiagramView key={d.id} diagram={d} />
              ))}
              {questions.map((q) => (
                <div key={q.id} className="rounded border p-3">
                  <p className="text-body">
                    <span className="font-mono text-caption text-muted-foreground">{q.type}</span> {q.stem}
                  </p>
                  {q.options && <ul className="list-disc pl-5 text-body">{q.options.map((o) => <li key={o}>{o}</li>)}</ul>}
                  <p className="text-body">
                    <strong>Answer:</strong> {q.answer}
                  </p>
                  {q.hintLadder.length > 0 && <ol className="list-decimal pl-5 text-caption text-muted-foreground">{q.hintLadder.map((h) => <li key={h}>{h}</li>)}</ol>}
                </div>
              ))}
              {examples.map((w) => (
                <div key={w.id} className="rounded border p-3">
                  <p className="text-body font-medium">{w.problem}</p>
                  <ol className="list-decimal pl-5 text-body">{w.steps.map((s) => <li key={s}>{s}</li>)}</ol>
                </div>
              ))}
            </div>
          </details>
        );
      })}
    </section>
  );
}
