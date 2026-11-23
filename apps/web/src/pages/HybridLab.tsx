import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { getKernel, runUnmetered, useRuntime } from "@/ai/runtime";
import { useMeter } from "@/ai/shareMeter";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { InkCanvas } from "@/components/study/InkCanvas";
import { Card, CardContent } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Progress } from "@/components/ui/progress";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { announce } from "@/lib/live";
import { useTitle } from "@/lib/useTitle";
import { corpus, labStore, runLab, summarize, type ArmResult, type HandwritingRead, type HandwritingRow, type HandwritingSample, type LabProgress, type LabResult, type LabSummary, type Timing } from "@/lab/hybridLab";
import { inkSamples, linesOf, MAX_DRAWN_SAMPLES } from "@/lab/inkSamples";
import type { Drawing } from "@/study/ink";
import { renderInkImage, renderTextAsHandwriting } from "@/study/inkImage";
import { Page, PageHead } from "./Page";

/** The launch quality bar for on-device grading (the tracked eval thresholds). */
const AGREEMENT_BAR = 0.8;

const pct = (value: number | null) => (value === null ? "n/a" : `${Math.round(value * 100)}%`);
const sec = (ms: number | null) => (ms === null ? "n/a" : `${(ms / 1000).toFixed(1)} s`);

function Bar({ value, label, tone = "device", mark }: { value: number | null; label: string; tone?: "device" | "cloud"; mark?: number }) {
  return (
    <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-muted-strong" role="img" aria-label={`${label}: ${pct(value)}`}>
      <div className={tone === "device" ? "h-full bg-run-device" : "h-full bg-run-cloud"} style={{ width: `${Math.round((value ?? 0) * 100)}%` }} />
      {mark !== undefined && <div className="absolute inset-y-0 w-0.5 bg-foreground/60" style={{ left: `${mark * 100}%` }} aria-hidden />}
    </div>
  );
}

function TimingRows({ name, device, cloud }: { name: string; device: Timing; cloud: Timing }) {
  const cell = (t: Timing, key: "firstWordMs" | "totalMs") => (t.runs === 0 ? "not run" : sec(t[key]));
  return (
    <TableRow>
      <TableCell>{name}</TableCell>
      <TableCell className="tabular-nums">{cell(device, "firstWordMs")}</TableCell>
      <TableCell className="tabular-nums">{cell(device, "totalMs")}</TableCell>
      <TableCell className="tabular-nums">{cell(cloud, "firstWordMs")}</TableCell>
      <TableCell className="tabular-nums">{cell(cloud, "totalMs")}</TableCell>
      <TableCell className="tabular-nums text-muted-foreground">
        {device.runs} / {cloud.runs}
      </TableCell>
    </TableRow>
  );
}

const armText = (arm: ArmResult<{ marks: number }>) => (arm.status === "ok" ? String(arm.marks) : arm.status === "skipped" ? "not run" : "failed");

const readText = (arm: ArmResult<HandwritingRead>) => (arm.status === "ok" ? (arm.readable ? `${pct(arm.errorRate)} off` : "could not read") : arm.status === "skipped" ? "not run" : "failed");

/** Pages the owner draws themselves: real handwriting is the measurement that matters, so they are added here and run on both arms. */
function DrawnSamples({ samples, onChange, disabled }: { samples: HandwritingSample[]; onChange(next: HandwritingSample[]): void; disabled: boolean }) {
  const drawing = useRef<Drawing | null>(null);
  const [text, setText] = useState("");
  const [page, setPage] = useState(0);
  const [blank, setBlank] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  const onDraw = useCallback((next: Drawing) => {
    drawing.current = next;
    setBlank(next.strokes.length === 0);
  }, []);
  const lines = linesOf(text);

  async function add() {
    if (!drawing.current || blank || lines.length === 0) return;
    setProblem(null);
    try {
      const image = await renderInkImage(drawing.current);
      onChange([...samples, { id: `drawn-${Date.now().toString(36)}`, lines, source: "drawn", image }]);
      setText("");
      setBlank(true);
      drawing.current = null;
      setPage((n) => n + 1);
      announce("Sample added");
    } catch {
      setProblem("That page could not be saved. Try again.");
    }
  }

  return (
    <section aria-labelledby="lab-drawn" className="space-y-3">
      <h2 id="lab-drawn" className="font-display text-title-s font-semibold">
        Handwriting: your own pages
      </h2>
      <Card className="py-0">
        <CardContent className="space-y-4 p-5">
          <p className="text-body">
            The lab's own handwriting samples are typed out in a cursive face, which reads more easily than a real hand. To measure real handwriting, write a page here and type what it says. The lab then has the device and the cloud read it and compares both to what you typed. Pages stay on this device.
          </p>
          {samples.length >= MAX_DRAWN_SAMPLES ? (
            <p className="text-body text-muted-foreground">You have {MAX_DRAWN_SAMPLES} pages, the most the lab keeps. Remove one to add another.</p>
          ) : (
            <>
              <InkCanvas key={page} onChange={onDraw} disabled={disabled} />
              <div className="space-y-1">
                <label htmlFor="lab-drawn-text" className="text-body font-medium">
                  What the page says (one line per line you wrote)
                </label>
                <Textarea id="lab-drawn-text" rows={3} value={text} onChange={(e) => setText(e.target.value)} disabled={disabled} />
              </div>
              <Button variant="secondary" onClick={() => void add()} disabled={disabled || blank || lines.length === 0} className="pointer-coarse:h-11">
                Add this page
              </Button>
              {problem && (
                <p role="alert" className="text-body text-destructive">
                  {problem}
                </p>
              )}
            </>
          )}
          {samples.length > 0 && (
            <ul className="divide-y rounded-md border">
              {samples.map((sample) => (
                <li key={sample.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                  <span className="min-w-0 flex-1 text-body">
                    <span className="font-mono text-caption text-muted-foreground">{sample.lines.length} {sample.lines.length === 1 ? "line" : "lines"}: </span>
                    {sample.lines.join(" / ")}
                  </span>
                  <Button variant="ghost" size="sm" disabled={disabled} onClick={() => onChange(samples.filter((s) => s.id !== sample.id))} className="pointer-coarse:h-11">
                    Remove
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </section>
  );
}

function HandwritingSection({ summary, rows }: { summary: LabSummary["handwriting"]; rows: HandwritingRow[] }) {
  const cell = (which: "device" | "cloud") => {
    const a = summary[which];
    return a.of === 0 ? "not run" : `${pct(a.medianErrorRate)} off, ${a.exact} of ${a.of} exact`;
  };
  return (
    <section aria-labelledby="lab-ink" className="space-y-3">
      <h2 id="lab-ink" className="font-display text-title-s font-semibold">
        Handwriting: how well is it read?
      </h2>
      <Card className="py-0">
        <CardContent className="space-y-3 p-5">
          <dl className="grid grid-cols-1 gap-2 text-body @min-[560px]/stage:grid-cols-2">
            <div>
              <dt className="text-caption text-muted-foreground">On this device, middle error rate</dt>
              <dd className="tabular-nums">{cell("device")}</dd>
            </div>
            <div>
              <dt className="text-caption text-muted-foreground">In the cloud, middle error rate</dt>
              <dd className="tabular-nums">{cell("cloud")}</dd>
            </div>
            <div>
              <dt className="text-caption text-muted-foreground">On this device, said it was unsure</dt>
              <dd className="tabular-nums">{summary.device.of === 0 ? "not run" : `${summary.device.unsure} of ${summary.device.of}`}</dd>
            </div>
            <div>
              <dt className="text-caption text-muted-foreground">Speed (device / cloud, whole read)</dt>
              <dd className="tabular-nums">
                {summary.device.of === 0 ? "not run" : sec(summary.device.totalMs)} / {summary.cloud.of === 0 ? "not run" : sec(summary.cloud.totalMs)}
              </dd>
            </div>
          </dl>
          <p className="text-caption text-muted-foreground">
            Error rate is the number of characters to change, over the length of what the page says (0% is exact; case and spacing are ignored). It counts the lines the model read, before the learner fixes anything.
          </p>
        </CardContent>
      </Card>
      <div className="overflow-x-auto rounded-lg border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Page</TableHead>
              <TableHead>Made</TableHead>
              <TableHead>Device</TableHead>
              <TableHead>Cloud</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.id}>
                <TableCell className="font-mono text-caption">{row.id}</TableCell>
                <TableCell>{row.source === "drawn" ? "Drawn by you" : "Typeset (proxy)"}</TableCell>
                <TableCell className="tabular-nums">{readText(row.device)}</TableCell>
                <TableCell className="tabular-nums">{readText(row.cloud)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}

function download(result: LabResult, summary: LabSummary) {
  const blob = new Blob([JSON.stringify({ app: "Learning OS Hybrid Lab", result, summary }, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `hybrid-lab-${new Date(result.finishedAt).toISOString().slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

/**
 * Hybrid Lab: the same fixed set of short answers, explain prompts and hint questions run on this device and in the cloud,
 * with the comparison shown plainly. On-device results are only ever from the device (that arm cannot leave it), cloud results
 * are labelled as cloud, and whatever could not run is listed rather than left blank. Results stay on this device.
 */
export function HybridLab() {
  useTitle("Hybrid Lab");
  const runtime = useRuntime();
  const meter = useMeter();
  const [result, setResult] = useState<LabResult | null>(() => labStore.load());
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<LabProgress | null>(null);
  const [drawn, setDrawn] = useState<HandwritingSample[]>(() => inkSamples.load());
  const changeDrawn = (next: HandwritingSample[]) => {
    setDrawn(next);
    inkSamples.save(next);
  };
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const deviceReady = runtime.device === "ready";
  const summary = result ? summarize(result) : null;
  const items = corpus.grading.length + corpus.explain.length + corpus.hints.length + corpus.handwriting.length + drawn.length + corpus.search.queries.length;

  async function start() {
    const kernel = getKernel();
    if (!kernel) return;
    const controller = new AbortController();
    abort.current = controller;
    setRunning(true);
    setProgress({ done: 0, total: items * 2, label: "Starting" });
    announce("Hybrid Lab started");
    try {
      const next = await runLab(kernel, {
        env: { online: runtime.online, deviceReady },
        signal: controller.signal,
        onProgress: setProgress,
        wrap: runUnmetered,
        renderHandwriting: renderTextAsHandwriting,
        drawnSamples: drawn,
      });
      labStore.save(next);
      setResult(next);
      announce("Hybrid Lab finished");
    } finally {
      setRunning(false);
      setProgress(null);
      abort.current = null;
    }
  }

  const blocked = !getKernel() || (!deviceReady && !runtime.online);

  return (
    <Page width="wide">
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink asChild>
              <Link to="/settings/device">This device</Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>Hybrid Lab</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <PageHead
        title="Hybrid Lab"
        sub={`Runs ${corpus.grading.length} short answers, ${corpus.explain.length} explain prompts, ${corpus.hints.length} hint questions and ${corpus.handwriting.length + drawn.length} handwriting pages on this device and in the cloud, and compares them. It also tries ${corpus.search.queries.length} searches of a pack three ways.`}
      />

      <Card className="py-0">
        <CardContent className="space-y-4 p-5">
          <ul className="space-y-1 text-body">
            <li>
              On this device: <strong>{deviceReady ? "model ready" : "no model ready, so the on-device runs will be skipped"}</strong>
            </li>
            <li>
              Connection: <strong>{runtime.online ? "online" : "offline, so the cloud runs will be skipped"}</strong>
            </li>
          </ul>
          <p className="text-caption text-muted-foreground">
            The on-device runs are kept on this device, so a cloud answer can never be counted as an on-device one. The lab's runs are not added to the share meter. Results are kept on this device. It takes a few minutes.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            {running ? (
              <Button variant="secondary" onClick={() => abort.current?.abort()} className="pointer-coarse:h-11">
                Stop
              </Button>
            ) : (
              <Button onClick={() => void start()} disabled={blocked} className="pointer-coarse:h-11">
                {result ? "Run it again" : "Run the lab"}
              </Button>
            )}
            {result && summary && !running && (
              <Button variant="outline" onClick={() => download(result, summary)} className="pointer-coarse:h-11">
                Download results (JSON)
              </Button>
            )}
          </div>
          {running && progress && (
            <div role="status" aria-live="polite" className="space-y-2">
              <Progress value={Math.round((progress.done / Math.max(1, progress.total)) * 100)} tone="device" aria-label="Hybrid Lab progress" />
              <p className="text-body">
                {progress.label} ({progress.done} of {progress.total})
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      <DrawnSamples samples={drawn} onChange={changeDrawn} disabled={running} />

      {!result && !running && <p className="text-body text-muted-foreground">No results yet. Run the lab to see the comparison here.</p>}

      {result && summary && (
        <>
          {summary.notRun.length > 0 && (
            <Alert variant="info">
              <AlertTitle>Some of it could not run</AlertTitle>
              <AlertDescription className="space-y-1 text-foreground">
                <ul className="list-disc pl-5">
                  {summary.notRun.map((n, i) => (
                    <li key={i}>
                      {n.arm === "device" ? "On this device" : "In the cloud"}, {n.what}: {n.count} {n.count === 1 ? "run" : "runs"}. {n.why}
                    </li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          )}

          <section aria-labelledby="lab-grading" className="space-y-3">
            <h2 id="lab-grading" className="font-display text-title-s font-semibold">
              Grading: do the device and the cloud agree?
            </h2>
            <Card className="py-0">
              <CardContent className="space-y-3 p-5">
                <p className="text-body">
                  {summary.grading.compared === 0
                    ? "Nothing was marked by both, so there is no agreement to show."
                    : `${summary.grading.agreeing} of ${summary.grading.compared} answers were marked within one mark of each other: ${pct(summary.grading.agreement)}.`}
                </p>
                <Bar value={summary.grading.agreement} label="Agreement within one mark" mark={AGREEMENT_BAR} />
                <p className="text-caption text-muted-foreground">The line marks the {pct(AGREEMENT_BAR)} quality bar.</p>
                <dl className="grid grid-cols-1 gap-2 text-body @min-[560px]/stage:grid-cols-2">
                  <div>
                    <dt className="text-caption text-muted-foreground">On this device, within one mark of a person's marks</dt>
                    <dd className="tabular-nums">
                      {summary.grading.deviceNearReference.within} of {summary.grading.deviceNearReference.of}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-caption text-muted-foreground">In the cloud, within one mark of a person's marks</dt>
                    <dd className="tabular-nums">
                      {summary.grading.cloudNearReference.within} of {summary.grading.cloudNearReference.of}
                    </dd>
                  </div>
                </dl>
              </CardContent>
            </Card>
          </section>

          {(result.handwriting?.length ?? 0) > 0 && <HandwritingSection summary={summary.handwriting} rows={result.handwriting!} />}

          <section aria-labelledby="lab-timing" className="space-y-3">
            <h2 id="lab-timing" className="font-display text-title-s font-semibold">
              Speed: first word and whole answer
            </h2>
            <p className="text-caption text-muted-foreground">
              Middle values. "First word" is the wait until the first text; "whole answer" is the time until it finished. A structured answer such as a grade arrives all at once, so its first word and whole answer are close.
            </p>
            <div className="overflow-x-auto rounded-lg border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Task</TableHead>
                    <TableHead>Device: first word</TableHead>
                    <TableHead>Device: whole answer</TableHead>
                    <TableHead>Cloud: first word</TableHead>
                    <TableHead>Cloud: whole answer</TableHead>
                    <TableHead>Runs (device / cloud)</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  <TimingRows name="Explain prompts" device={summary.explain.device} cloud={summary.explain.cloud} />
                  <TimingRows name="Grading" device={summary.grading.device} cloud={summary.grading.cloud} />
                </TableBody>
              </Table>
            </div>
            <div className="grid grid-cols-1 gap-3 @min-[560px]/stage:grid-cols-2">
              {(["device", "cloud"] as const).map((which) => (
                <div key={which} className="space-y-1">
                  <p className="text-caption text-muted-foreground">Explain, whole answer, {which === "device" ? "on this device" : "in the cloud"}</p>
                  <Bar
                    tone={which}
                    label={`Explain whole answer, ${which}`}
                    value={(() => {
                      const d = summary.explain.device.totalMs;
                      const c = summary.explain.cloud.totalMs;
                      const own = summary.explain[which].totalMs;
                      return own === null || d === null && c === null ? null : own / Math.max(d ?? 0, c ?? 0, 1);
                    })()}
                  />
                  <p className="text-caption tabular-nums">{summary.explain[which].runs === 0 ? "not run" : sec(summary.explain[which].totalMs)}</p>
                </div>
              ))}
            </div>
          </section>

          <section aria-labelledby="lab-hints" className="space-y-3">
            <h2 id="lab-hints" className="font-display text-title-s font-semibold">
              Hints: do any reveal the final answer?
            </h2>
            <Card className="py-0">
              <CardContent className="space-y-1 p-5 text-body">
                <p>
                  On this device: {summary.hints.device.of === 0 ? "not run" : `${summary.hints.device.revealing} of ${summary.hints.device.of} hints revealed the answer`}.
                </p>
                <p>In the cloud: {summary.hints.cloud.of === 0 ? "not run" : `${summary.hints.cloud.revealing} of ${summary.hints.cloud.of} hints revealed the answer`}.</p>
                <p className="text-caption text-muted-foreground">Counted with the same check the Practice screen uses before it shows a hint; the app replaces a revealing hint with the pack's own.</p>
              </CardContent>
            </Card>
          </section>

          <section aria-labelledby="lab-search" className="space-y-3">
            <h2 id="lab-search" className="font-display text-title-s font-semibold">
              Pack search: does a model's re-rank help?
            </h2>
            <p className="text-body text-muted-foreground">
              {summary.search.items === 0
                ? "Not in this run."
                : `Each of ${summary.search.items} questions is searched in code (BM25, no model), then the best ${8} results are put in order again by the on-device model, and by the cloud model. The score is how often the right passage comes first. When search finds fewer than ${8}, the list is filled with the other passages, so both models see the same number.`}
            </p>
            {summary.search.items > 0 && (
              <div className="overflow-x-auto rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Ranking</TableHead>
                      <TableHead className="text-right">Right passage first</TableHead>
                      <TableHead className="text-right">Average score (1 is best)</TableHead>
                      <TableHead className="text-right">Time per search</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(
                      [
                        ["Search only (no model)", summary.search.bm25],
                        ["Search, then this device re-ranks", summary.search.device],
                        ["Search, then the cloud re-ranks", summary.search.cloud],
                      ] as const
                    ).map(([name, part]) => (
                      <TableRow key={name}>
                        <TableCell>{name}</TableCell>
                        <TableCell className="text-right tabular-nums">{part.of === 0 ? "not run" : `${part.top1} of ${part.of}`}</TableCell>
                        <TableCell className="text-right tabular-nums">{part.mrr === null ? "n/a" : part.mrr.toFixed(2)}</TableCell>
                        <TableCell className="text-right tabular-nums">{part === summary.search.bm25 ? "instant" : part.runs === 0 ? "not run" : sec(part.totalMs)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </section>

          <section aria-labelledby="lab-share" className="space-y-3">
            <h2 id="lab-share" className="font-display text-title-s font-semibold">
              How much stayed on the device
            </h2>
            <Card className="py-0">
              <CardContent className="space-y-3 p-5">
                <p className="text-body">
                  In this lab, {summary.deviceShare.completed} of {summary.deviceShare.attempted} on-device runs completed on the device ({pct(summary.deviceShare.share)}).
                </p>
                <Bar value={summary.deviceShare.share} label="Share of on-device runs that completed on the device" />
                <p className="text-body">
                  In everyday use over the last 7 days: {meter.total === 0 ? "nothing has run yet" : `${meter.device} of ${meter.total} answers ran on this device`}.
                </p>
              </CardContent>
            </Card>
          </section>

          <section aria-labelledby="lab-items" className="space-y-3">
            <h2 id="lab-items" className="font-display text-title-s font-semibold">
              Each marked answer
            </h2>
            <div className="overflow-x-auto rounded-lg border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Answer</TableHead>
                    <TableHead>Out of</TableHead>
                    <TableHead>A person</TableHead>
                    <TableHead>Device</TableHead>
                    <TableHead>Cloud</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {result.grading.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell className="font-mono text-caption">{row.id}</TableCell>
                      <TableCell className="tabular-nums">{row.available}</TableCell>
                      <TableCell className="tabular-nums">{row.referenceMarks}</TableCell>
                      <TableCell className="tabular-nums">{armText(row.device)}</TableCell>
                      <TableCell className="tabular-nums">{armText(row.cloud)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <p className="text-caption text-muted-foreground">
              Run on {new Date(result.finishedAt).toLocaleString()}. The model was {result.startedWith.deviceReady ? "ready" : "not ready"} on this device and the connection was {result.startedWith.online ? "online" : "offline"} when it started.
            </p>
          </section>
        </>
      )}
    </Page>
  );
}
