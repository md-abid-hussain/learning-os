import { runStructured } from "@learning-os/kernel";
import { buildJobId } from "./lib/jobId";
import type { FlowBlock } from "@learning-os/schema";
import { ArrowDown, ArrowUp, Check, ChevronRight, Trash2 } from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { Reveal, ShimmerLines } from "@/components/fx";
import { Button } from "@/components/ui/button";
import { db, getKv } from "@/data/db";
import { preparePhoto, readImage, readPdf } from "@/features/library/lib/read";
import { ResultChip } from "@/features/route";
import { getJobs } from "@/jobs/runtime";
import { useRoute } from "@/features/route/useRoute";
import { SYLLABUS_DRAFT_KEY } from "@/features/omnibar/useOmnibar";
import { CloudUnreachable } from "@/components/ui/cloud-unreachable";
import { OfflineNotice } from "@/components/ui/offline-notice";
import { isCloudRefusal } from "@/jobs/labels";
import { getRuntimeState, trackedKernel } from "@/kernel/runtime";
import { isEnglish } from "@/kernel/tutor/tutorTasks";
import { detectLanguage, LANGUAGES, languageName } from "@/lib/language";
import { useTitle } from "@/lib/useTitle";
import { cn } from "@/lib/utils";
import { estimateTokens, SyllabusDraftSchema, buildRoadmap, syllabusTask, toCourse, toDraftCourses, type DraftCourse } from "./lib/syllabus";
import { saveCourses } from "./lib/store";
import type { Trace } from "@learning-os/kernel";

const FlowView = lazy(() => import("@/visuals/blocks/FlowView"));

type Step = "paste" | "reading" | "review" | "build";
const STEPS: { id: Step; label: string }[] = [
  { id: "paste", label: "Paste" },
  { id: "review", label: "Review" },
  { id: "build", label: "Build" },
];

/** Rough cloud calls to build one unit: the brief, the outline, a section per concept, diagrams. Shown so the choice is honest. */
const CALLS_PER_UNIT = 15;

const today = () => new Date().toISOString().slice(0, 10);

/**
 * Syllabus to course (product-spec 3.2): paste, the model reads it (on the device when it is short and the device is ready,
 * otherwise the cloud), a review where everything is editable beside the roadmap, then one choice about building. Nothing is
 * saved or sent for building until the last button.
 */
export function NewCourse() {
  useTitle("New course");
  const navigate = useNavigate();
  const [step, setStep] = useState<Step>("paste");
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  /** The last read failed because the cloud did not do it (not because of the text): shown as the shared unreachable state. */
  const [cloudDown, setCloudDown] = useState(false);
  const [trace, setTrace] = useState<Trace | null>(null);
  const [courses, setCourses] = useState<DraftCourse[]>([]);
  const [auto, setAuto] = useState(true);
  const [web, setWeb] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const abort = useRef<AbortController | null>(null);
  const [loadingFile, setLoadingFile] = useState(false);
  const [fileProgress, setFileProgress] = useState("");

  /** A text file, a PDF or a photo of a syllabus becomes text in the box, to be checked before it is read. */
  const loadFile = async (f: File | undefined, input: HTMLInputElement) => {
    input.value = "";
    if (!f) return;
    setError(null);
    setLoadingFile(true);
    try {
      let got: string | null;
      if (f.type.startsWith("image/")) {
        setFileProgress("Reading the photo…");
        got = await readImage(await preparePhoto(f), { device: 0, cloud: 0 });
      } else if (f.type === "application/pdf" || /\.pdf$/i.test(f.name)) {
        got = (await readPdf(f, (label) => setFileProgress(`${label}…`), { device: 0, cloud: 0 })).text;
      } else got = await f.text();
      if (!got?.trim()) setError("No readable text was found in that file.");
      else setText(got.slice(0, 60_000));
    } catch (e) {
      setError(e instanceof Error ? e.message : "That file could not be read.");
    } finally {
      setLoadingFile(false);
      setFileProgress("");
    }
  };
  const { allowance } = useRoute();

  // Text sent from the omnibar.
  useEffect(() => {
    void getKv<string>(SYLLABUS_DRAFT_KEY, "").then((v) => {
      if (v) setText((t) => t || v);
    });
  }, []);

  // While the model reads, the only thing known is how long it has been: show that, not made-up stages.
  useEffect(() => {
    if (step !== "reading") return;
    setSeconds(0);
    const started = Date.now();
    const id = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(id);
  }, [step]);

  const read = async () => {
    const kernel = trackedKernel();
    if (!kernel) return setError("AI is not set up in this build, so a syllabus cannot be read yet.");
    if (text.trim().length < 20) return setError("Paste a bit more: a syllabus, a semester plan or a list of units.");
    setError(null);
    setCloudDown(false);
    setStep("reading");
    const controller = new AbortController();
    abort.current = controller;
    try {
      const result = await runStructured(kernel, { ...syllabusTask(text, today()), signal: controller.signal }, SyllabusDraftSchema);
      if (result.status === "queued") {
        setError("You are offline and this needs the cloud. It was saved: try again when you are back online.");
        return setStep("paste");
      }
      setTrace(result.runs.at(-1)?.trace ?? null);
      setCourses(toDraftCourses(result.value, { text, today: today() }));
      setStep("review");
    } catch (e) {
      if (controller.signal.aborted) return setStep("paste");
      console.warn("syllabus.parse failed", e, (e as { issues?: unknown; text?: unknown })?.issues ?? "", String((e as { rawText?: unknown })?.rawText ?? "").slice(0, 400));
      const down = e instanceof Error && (/OFFLINE|CLOUD_LIMIT|NEEDS/.test(e.message) || isCloudRefusal(e.message));
      setCloudDown(down);
      setError(down ? null : "The text could not be turned into a course. Try pasting just the part with the units, or in a plainer layout.");
      setStep("paste");
    }
  };

  const create = async () => {
    const now = Date.now();
    const built = courses.map((c) => toCourse(c, now, { where: "cloud", auto, enrichWithWeb: web }));
    await saveCourses(built, now);
    await db.kv.delete(SYLLABUS_DRAFT_KEY);
    if (auto) {
      const jobs = getJobs();
      for (const course of built) {
        for (const unit of course.units) {
          await jobs.enqueue({ id: buildJobId(course.id, unit.id), kind: "unit.build", where: "cloud", params: { courseId: course.id, unitId: unit.id, title: `${course.title}: ${unit.title}` } });
        }
      }
    }
    toast.success(auto ? `${built.length === 1 ? "Course" : `${built.length} courses`} added. Building the units in the background.` : `${built.length === 1 ? "Course" : `${built.length} courses`} added.`);
    navigate(built.length === 1 ? `/course/${built[0]!.id}` : "/library?tab=courses");
  };

  const totalUnits = courses.reduce((n, c) => n + c.units.length, 0);
  const index = STEPS.findIndex((s) => s.id === (step === "reading" ? "paste" : step));

  return (
    <div className="flex flex-col gap-8">
      <Reveal as="header" className="flex flex-col gap-4">
        <h1 className="font-serif text-h2 sm:text-h1">New course</h1>
        <ol className="flex flex-wrap items-center gap-3" aria-label="Steps">
          {STEPS.map((s, i) => (
            <li key={s.id} aria-current={i === index ? "step" : undefined} className={cn("flex items-center gap-2 text-small", i === index ? "font-medium text-ink" : "text-ink-2")}>
              <span className={cn("grid size-6 place-items-center rounded-full border text-caption", i < index ? "border-ink bg-ink text-paper" : i === index ? "border-ink" : "border-line")}>{i < index ? <Check aria-hidden="true" className="size-3.5" /> : i + 1}</span>
              {s.label}
            </li>
          ))}
        </ol>
      </Reveal>

      {step === "paste" && (
        <Reveal className="flex max-w-[860px] flex-col gap-4">
          <label className="flex flex-col gap-2 text-small text-ink-2">
            Paste your syllabus, semester plan or list of units
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={14}
              placeholder={"Operating Systems\nWeek 1-2: Processes and threads\nWeek 3: CPU scheduling ..."}
              className="resize-y rounded-card border border-line bg-surface p-4 text-body text-ink"
            />
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={() => void read()} disabled={text.trim().length < 20}>
              Read it
            </Button>
            <label className={cn("inline-flex h-11 cursor-pointer items-center rounded-control border border-line px-4 text-small hover:bg-surface-2", loadingFile && "pointer-events-none opacity-60")}>
              {loadingFile ? fileProgress || "Reading…" : "Or choose a file or photo"}
              <input type="file" accept=".txt,.md,.pdf,text/plain,application/pdf,image/*" className="sr-only" onChange={(e) => void loadFile(e.target.files?.[0], e.target)} />
            </label>
            <span className="text-small text-ink-2">
              {!isEnglish(detectLanguage(text)) ? `Written in ${languageName(detectLanguage(text))}: read in the cloud, because on-device reading is in English.` : getRuntimeState().device === "ready" && estimateTokens(text) <= 3000 ? "Short enough to read on this device." : "Longer text is read in the cloud."}
            </span>
          </div>
          {error && (
            <p role="alert" className="text-small text-danger">
              {error}
            </p>
          )}
          {cloudDown && <CloudUnreachable works="Your text is kept here. Come back to it when the cloud is reachable." onRetry={() => void read()} />}
        </Reveal>
      )}

      {step === "reading" && (
        <Reveal className="flex max-w-[560px] flex-col gap-4" aria-label="Reading">
          <p role="status" className="flex items-baseline gap-3 text-body">
            Reading your syllabus
            <span className="font-mono text-mono text-ink-2" aria-hidden="true">
              {seconds} s
            </span>
            <span className="text-small text-ink-2">{getRuntimeState().device === "ready" && estimateTokens(text) <= 3000 && isEnglish(detectLanguage(text)) ? "On this device" : "In the cloud"}</span>
          </p>
          <ShimmerLines lines={4} />
          <Button variant="outline" className="self-start" onClick={() => abort.current?.abort()}>
            Cancel
          </Button>
        </Reveal>
      )}

      {step === "review" && (
        <Reveal className="flex flex-col gap-8">
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-body text-ink-2">
              Found {courses.length} {courses.length === 1 ? "course" : "courses"} and {totalUnits} {totalUnits === 1 ? "unit" : "units"}. Change anything that is wrong.
            </p>
            {trace && <ResultChip trace={trace} />}
          </div>
          {courses.map((course, ci) => (
            <CourseReview key={course.id} course={course} onChange={(next) => setCourses((all) => all.map((c, i) => (i === ci ? next : c)))} onRemove={() => setCourses((all) => all.filter((_, i) => i !== ci))} />
          ))}
          <div className="flex gap-3">
            <Button onClick={() => setStep("build")} disabled={courses.length === 0 || courses.some((c) => c.units.length === 0)}>
              Looks right
            </Button>
            <Button variant="ghost" onClick={() => setStep("paste")}>
              Back
            </Button>
          </div>
        </Reveal>
      )}

      {step === "build" && (
        <Reveal className="flex max-w-[760px] flex-col gap-6">
          <div role="radiogroup" aria-label="How to build" className="flex flex-col gap-3">
            {[
              { v: true, title: "Build all units now", body: `In the cloud, about ${CALLS_PER_UNIT} calls a unit (${CALLS_PER_UNIT * totalUnits} for ${totalUnits} ${totalUnits === 1 ? "unit" : "units"}). You have ${allowance.left} left today; builds pause when it runs out.` },
              { v: false, title: "Add the courses only", body: "Build each unit when you open it." },
            ].map((o) => (
              <button key={String(o.v)} type="button" role="radio" aria-checked={auto === o.v} onClick={() => setAuto(o.v)} className={cn("flex flex-col gap-1 rounded-card border p-4 text-left transition-colors", auto === o.v ? "border-ink bg-surface-2" : "border-line hover:bg-surface-2")}>
                <span className="text-body font-medium">{o.title}</span>
                <span className="text-small text-ink-2">{o.body}</span>
              </button>
            ))}
          </div>
          {auto && <OfflineNotice doing="Building units" then="You can still add the course now and build a unit when you are back online." />}
          <label className="flex items-start gap-3 text-body pointer-coarse:min-h-11">
            <input type="checkbox" checked={web} onChange={(e) => setWeb(e.target.checked)} className="mt-1.5 size-4 pointer-coarse:size-6" />
            <span>
              Look up each unit on the web
              <span className="block text-small text-ink-2">Google Search in the cloud adds sources. Only unit titles and topics are sent.</span>
            </span>
          </label>
          <p className="rounded-control bg-surface-2 p-3 text-caption text-ink-2">
            Units come from your syllabus topics and what the model knows, not your textbook. Add notes in the Library to ground them. Builds run while the app is open.
          </p>
          <div className="flex gap-3">
            <Button onClick={() => void create()}>{auto ? "Add and build" : "Add courses"}</Button>
            <Button variant="ghost" onClick={() => setStep("review")}>
              Back
            </Button>
          </div>
        </Reveal>
      )}
    </div>
  );
}

function CourseReview({ course, onChange, onRemove }: { course: DraftCourse; onChange: (c: DraftCourse) => void; onRemove: () => void }) {
  const roadmap = useMemo<FlowBlock>(() => buildRoadmap(course), [course]);
  const [wide] = useState(() => typeof window !== "undefined" && window.matchMedia?.("(min-width: 1100px)").matches === true);
  const exam = course.exams[0];
  const move = (i: number, d: -1 | 1) => {
    const units = [...course.units];
    const j = i + d;
    if (j < 0 || j >= units.length) return;
    [units[i], units[j]] = [units[j]!, units[i]!];
    // Prerequisites must point at earlier units, so a unit moved above what it builds on loses that link.
    const pos = new Map(units.map((u, k) => [u.id, k]));
    const deps = Object.fromEntries(units.map((u) => [u.id, (course.deps[u.id] ?? []).filter((id) => (pos.get(id) ?? 0) < (pos.get(u.id) ?? 0))]));
    onChange({ ...course, units: units.map((u, k) => ({ ...u, order: k })), deps });
  };
  const rename = (i: number, title: string) => onChange({ ...course, units: course.units.map((u, k) => (k === i ? { ...u, title } : u)) });
  const drop = (i: number) => {
    const gone = course.units[i]!.id;
    onChange({ ...course, units: course.units.filter((_, k) => k !== i).map((u, k) => ({ ...u, order: k })), deps: Object.fromEntries(Object.entries(course.deps).filter(([k]) => k !== gone).map(([k, v]) => [k, v.filter((id) => id !== gone)])), exams: course.exams.map((e) => ({ ...e, unitIds: e.unitIds.filter((id) => id !== gone) })).filter((e) => e.unitIds.length > 0) });
  };

  return (
    <section aria-label={course.title} className="flex flex-col gap-5 rounded-sheet border border-line bg-surface p-5 sm:p-7">
      <div className="flex flex-wrap items-center gap-3">
        <label className="min-w-[240px] flex-1">
          <span className="sr-only">Course title</span>
          <input value={course.title} onChange={(e) => onChange({ ...course, title: e.target.value })} maxLength={120} className="h-12 w-full rounded-control border border-transparent bg-transparent px-1 font-serif text-[28px] hover:border-line focus:border-ink" />
        </label>
        <Button variant="ghost" size="sm" className="pointer-coarse:h-11" onClick={onRemove}>
          Remove course
        </Button>
      </div>
      <div className="grid gap-6 min-[1100px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-3">
          <ol className="flex flex-col gap-2">
            {course.units.map((u, i) => (
              <li key={u.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-control border border-line p-2 sm:flex-nowrap">
                <span className="w-6 text-center font-mono text-mono text-ink-2">{i + 1}</span>
                <div className="min-w-0 basis-[calc(100%-2rem)] sm:flex-1 sm:basis-0">
                  <input aria-label={`Unit ${i + 1} title`} value={u.title} onChange={(e) => rename(i, e.target.value)} maxLength={120} className="h-9 w-full rounded border border-transparent bg-transparent px-1.5 text-body hover:border-line focus:border-ink pointer-coarse:h-11" />
                  <div className="px-1.5 text-caption text-ink-2">
                    {[u.weeks, u.topics.length ? `${u.topics.length} ${u.topics.length === 1 ? "topic" : "topics"}` : null, (course.deps[u.id] ?? []).length ? "builds on earlier units" : null].filter(Boolean).join(" · ") || "No topics listed"}
                  </div>
                </div>
                <div className="ml-auto flex items-center">
                <button type="button" aria-label={`Move ${u.title} up`} disabled={i === 0} onClick={() => move(i, -1)} className="grid size-9 place-items-center rounded-full text-ink-2 hover:bg-surface-2 disabled:opacity-30 pointer-coarse:size-11">
                  <ArrowUp aria-hidden="true" className="size-4" />
                </button>
                <button type="button" aria-label={`Move ${u.title} down`} disabled={i === course.units.length - 1} onClick={() => move(i, 1)} className="grid size-9 place-items-center rounded-full text-ink-2 hover:bg-surface-2 disabled:opacity-30 pointer-coarse:size-11">
                  <ArrowDown aria-hidden="true" className="size-4" />
                </button>
                <button type="button" aria-label={`Delete ${u.title}`} onClick={() => drop(i)} className="grid size-9 place-items-center rounded-full text-ink-2 hover:bg-surface-2 hover:text-danger pointer-coarse:size-11">
                  <Trash2 aria-hidden="true" className="size-4" />
                </button>
                </div>
              </li>
            ))}
          </ol>
          <label className="flex items-center gap-3 text-small text-ink-2">
            Language
            <select
              value={course.language}
              onChange={(e) => onChange({ ...course, language: e.target.value })}
              className="h-10 rounded-control border border-line bg-paper px-3 text-ink pointer-coarse:h-11"
            >
              {LANGUAGES.some((l) => l.code === course.language) ? null : <option value={course.language}>{languageName(course.language)}</option>}
              {LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.name}
                </option>
              ))}
            </select>
            {!isEnglish(course.language) && <span className="text-caption">Uses the cloud</span>}
          </label>
          <label className="flex items-center gap-3 text-small text-ink-2">
            Exam date
            <input
              type="date"
              value={exam?.date ?? ""}
              onChange={(e) => onChange({ ...course, exams: e.target.value ? [{ unitIds: course.units.map((u) => u.id), date: e.target.value, label: exam?.label }, ...course.exams.slice(1)] : course.exams.slice(1) })}
              className="h-10 rounded-control border border-line bg-paper px-3 text-ink pointer-coarse:h-11"
            />
            {!exam && <span className="text-warn">No exam date found</span>}
          </label>
          {course.exams.length > 1 ? (
            <p className="text-small text-ink-2">
              Also: {course.exams.slice(1).map((e) => `${e.label ?? "Exam"} ${e.date}`).join(", ")}
            </p>
          ) : null}
        </div>
        {/* Open beside the units on a wide screen, closed behind its name on a narrow one. */}
        <details open={wide} className="group">
          <summary className="mb-2 flex cursor-pointer list-none items-center gap-1.5 text-caption font-medium uppercase tracking-wide text-ink-2 [&::-webkit-details-marker]:hidden">
            <ChevronRight aria-hidden="true" className="size-3.5 transition-transform group-open:rotate-90" />
            Roadmap
          </summary>
          <Suspense fallback={<ShimmerLines lines={4} />}>
            <FlowView block={roadmap} direction="TB" height={Math.min(640, 32 + course.units.length * 96)} />
          </Suspense>
        </details>
      </div>
    </section>
  );
}

export { NewCourse as Component };
