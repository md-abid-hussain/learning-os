import { runStructured } from "@learning-os/kernel";
import { buildJobId } from "./lib/jobId";
import type { FlowBlock } from "@learning-os/schema";
import { ArrowDown, ArrowUp, Check, ChevronRight, ExternalLink, Loader2, Paperclip, Trash2, X } from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { askAgent } from "@/agent/ask";
import { loadCourseDraft } from "@/agent/courseDraft";
import { createThread, setProposalOutcome, threadMessages, type StoredMessage } from "@/agent/history";
import { stopRun, useLiveRun } from "@/agent/live";
import { StepTrace } from "@/agent/ui/StepTrace";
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
import { baseLanguage, detectLanguage, LANGUAGES, languageName } from "@/lib/language";
import { useTitle } from "@/lib/useTitle";
import { cn } from "@/lib/utils";
import { classifyStart, draftFromAgent, estimateTokens, findLinks, goalDraftTask, GoalDraftSchema, goalResearchTask, goalToSyllabus, linkOutline, readLinkTask, SyllabusDraftSchema, buildRoadmap, syllabusTask, toCourse, toDraftCourses, type DraftCourse, type StartInput } from "./lib/syllabus";
import { saveCourses } from "./lib/store";
import { CatalogSummary, UnitRow } from "./TopicPicker";
import { catalogCourse, draftFromCatalogCourse, getCatalog, getCatalogCourseIO, outlineOf, publishCatalogCourse } from "@/catalog";
import { copyReadyUnits } from "@/catalog/fromCatalog";
import { courseSubjects, useTopicMatches } from "@/catalog/useTopicMatches";
import { matchAcross } from "@/catalog/match";
import type { Kernel, Trace } from "@learning-os/kernel";

/**
 * Each topic that matches a topic in the shared catalog keeps its key, so the build copies it instead of writing it. Without
 * the catalog (offline, not configured) the course is saved as it is.
 */
async function withCatalogKeys(course: DraftCourse): Promise<DraftCourse> {
  const store = getCatalog();
  if (!store) return course;
  const level = course.level ?? "beginner";
  const flat = course.units.flatMap((u) => u.topics.map((t) => ({ title: t.title.trim() || t.id, level, language: baseLanguage(course.language || "en") })));
  const found = await matchAcross(store, courseSubjects(course), flat).catch(() => flat.map(() => null));
  let i = 0;
  return {
    ...course,
    units: course.units.map((u) => ({
      ...u,
      topics: u.topics.map((t) => {
        const m = found[i++];
        const { catalogKey: _old, ...rest } = t;
        return m ? { ...rest, catalogKey: m.key } : rest;
      }),
    })),
  };
}

/** A new course never replaces one already on this device: a repeated id ("c-software-testing") gets a number. */
async function uniqueCourseIds(drafts: DraftCourse[]): Promise<DraftCourse[]> {
  const taken = new Set((await db.courses.toCollection().primaryKeys()).map(String));
  return drafts.map((d) => {
    let id = d.id;
    for (let n = 2; taken.has(id); n++) id = `${d.id.slice(0, 60)}-${n}`;
    taken.add(id);
    return id === d.id ? d : { ...d, id };
  });
}

/** An error whose message is written for the learner. */
class UserFacing extends Error {}

const FlowView = lazy(() => import("@/visuals/blocks/FlowView"));

type Step = "start" | "working" | "review" | "build";
const STEPS: { id: Step; label: string }[] = [
  { id: "start", label: "Start" },
  { id: "review", label: "Review" },
  { id: "build", label: "Build" },
];

type Kind = StartInput["kind"];
const KIND_LABEL: Record<Kind, string> = { goal: "Goal", links: "Links", syllabus: "Syllabus" };
const KIND_HINT: Record<Kind, string> = {
  goal: "Searches the web and drafts units.",
  links: "Reads the pages and finds the units.",
  syllabus: "Finds the units in your text.",
};
const EXAMPLES = ["I want to build a multiplayer game in Unreal Engine 5.8", "https://roadmap.sh/qa", "Learn statistics for data science"];

/** One thing the model did while making the draft, shown as it happens. */
interface WorkStep {
  id: string;
  label: string;
  state: "running" | "done" | "failed";
}

/** A page the draft rests on (web search sources, or the links that were read). */
interface DraftSource {
  uri: string;
  title?: string;
}

/** Rough cloud calls to build one unit: the brief, the outline, a section per concept, diagrams. Shown so the choice is honest. */
const CALLS_PER_UNIT = 15;

const today = () => new Date().toISOString().slice(0, 10);
const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

/**
 * New course (agent rework plan 3.4, C5): one box takes a goal, links, a file or a pasted syllabus. A goal is researched on
 * the web and drafted into units with hours; a link is read and its structure parsed; a syllabus is parsed. Every step shows
 * as it happens. Then a review where everything is editable beside the roadmap, then one choice about building. Nothing is
 * saved or sent for building until the last button.
 */
export function NewCourse() {
  useTitle("New course");
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const draftId = params.get("draft");
  const catalogKeyParam = params.get("catalog");
  /** Where the draft came from: only a web outline (a goal researched online, a public page) is shared as a catalog course. */
  const [origin, setOrigin] = useState<"web" | "pasted" | "catalog" | null>(null);
  /** The study agent's thread while it researches a goal, for its live steps. */
  const [agentThread, setAgentThread] = useState<string | null>(null);
  const agentRun = useLiveRun(agentThread);
  /** What the agent did (its searches and reads), kept for the review. */
  const [agentSteps, setAgentSteps] = useState<NonNullable<StoredMessage["steps"]>>([]);
  const [step, setStep] = useState<Step>("start");
  const [text, setText] = useState("");
  /** The learner's choice of how to read the box; null follows what the text looks like. */
  const [kindChoice, setKindChoice] = useState<Kind | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The last read failed because the cloud did not do it (not because of the text): shown as the shared unreachable state. */
  const [cloudDown, setCloudDown] = useState(false);
  const [trace, setTrace] = useState<Trace | null>(null);
  const [courses, setCourses] = useState<DraftCourse[]>([]);
  const [sources, setSources] = useState<DraftSource[]>([]);
  const [work, setWork] = useState<WorkStep[]>([]);
  const [auto, setAuto] = useState(true);
  const [web, setWeb] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const abort = useRef<AbortController | null>(null);
  const [loadingFile, setLoadingFile] = useState(false);
  const [fileProgress, setFileProgress] = useState("");

  const detected = useMemo(() => classifyStart(text), [text]);
  const kind: Kind = kindChoice ?? detected.kind;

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
      else {
        setText(got.slice(0, 60_000));
        setKindChoice("syllabus");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "That file could not be read.");
    } finally {
      setLoadingFile(false);
      setFileProgress("");
    }
  };
  const { allowance } = useRoute();

  // A course the study agent proposed elsewhere (omnibar, Library, Tutor) opens straight in review.
  useEffect(() => {
    if (!draftId) return;
    void loadCourseDraft(draftId).then((d) => {
      const draft = d ? draftFromAgent(d) : null;
      if (!d || !draft) return setError("That course draft is no longer on this device. Say what you want to learn instead.");
      setText(d.goal);
      setCourses([draft]);
      // Drafted from the learner's own material (a P# citation) is never shared; only a draft from the web is.
      setOrigin(d.citations.some((r) => r.label.startsWith("P")) ? "pasted" : "web");
      setSources(d.citations.flatMap((r) => (r.url ? [{ uri: r.url, title: r.title }] : [])));
      setStep("review");
    });
  }, [draftId]);

  // A course from the shared catalog ("Use and pick topics") opens in review with its topics filled in.
  useEffect(() => {
    if (!catalogKeyParam) return;
    if (!/^[a-z0-9~-]{1,400}$/.test(catalogKeyParam)) return setError("That course is not in the catalog any more. Say what you want to learn instead.");
    void catalogCourse(catalogKeyParam).catch(() => null).then((c) => {
      if (!c) return setError("That course is not in the catalog any more. Say what you want to learn instead.");
      setCourses([draftFromCatalogCourse(c)]);
      setOrigin("catalog");
      setStep("review");
    });
  }, [catalogKeyParam]);

  // Text sent from the omnibar.
  useEffect(() => {
    void getKv<string>(SYLLABUS_DRAFT_KEY, "").then((v) => {
      if (v) setText((t) => t || v);
    });
  }, []);

  // While the model works, the only thing known is how long it has been and which step it is on.
  useEffect(() => {
    if (step !== "working") return;
    setSeconds(0);
    const started = Date.now();
    const id = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(id);
  }, [step]);

  const begin = (id: string, label: string) => setWork((w) => [...w.filter((s) => s.id !== id), { id, label, state: "running" }]);
  const finish = (id: string, label: string, state: WorkStep["state"] = "done") => setWork((w) => w.map((s) => (s.id === id ? { ...s, label, state } : s)));

  /** The pasted (or read) syllabus text to a draft. */
  const parse = async (kernel: Kernel, body: string, signal: AbortSignal, label: string): Promise<DraftCourse[] | "queued"> => {
    begin("parse", label);
    const result = await runStructured(kernel, { ...syllabusTask(body, today()), signal }, SyllabusDraftSchema);
    if (result.status === "queued") return "queued";
    setTrace(result.runs.at(-1)?.trace ?? null);
    const drafts = toDraftCourses(result.value, { text: body, today: today() });
    const units = drafts.reduce((n, c) => n + c.units.length, 0);
    finish("parse", `Found ${units} ${units === 1 ? "unit" : "units"}`);
    return drafts;
  };

  /** Each link read with URL context; the pages that could be read become one outline for the parser. */
  const fromLinks = async (kernel: Kernel, urls: string[], note: string, signal: AbortSignal) => {
    const read = await Promise.all(
      urls.map(async (url, i) => {
        const id = `read-${i}`;
        begin(id, `Reading ${host(url)}`);
        try {
          const result = await kernel.run(readLinkTask(url, signal));
          const outline = result.status === "done" ? linkOutline(result.text) : null;
          finish(id, outline ? `Read ${host(url)}` : `Could not read ${host(url)}`, outline ? "done" : "failed");
          return outline ? { url, outline } : null;
        } catch (e) {
          if (signal.aborted) throw e;
          finish(id, `Could not read ${host(url)}`, "failed");
          return null;
        }
      }),
    );
    const pages = read.filter((p): p is { url: string; outline: string } => p !== null);
    if (pages.length === 0) throw new UserFacing("Those pages could not be read: they may need a sign-in. Paste the syllabus text instead.");
    setSources(pages.map((p) => ({ uri: p.url })));
    const body = [note, ...pages.map((p) => `SOURCE ${p.url}\n${p.outline}`)].filter(Boolean).join("\n\n");
    return parse(kernel, body, signal, "Finding the units");
  };

  /**
   * A goal goes to the study agent: it searches the web, reads the official pages and proposes units and topics with
   * propose_course, citing what it read. Its steps show as they happen. Asking here is the learner's approval to see the
   * draft, so the proposal opens straight in review (nothing is saved or built until the last button).
   */
  /** Set when the agent's draft drew on the learner's own material: such an outline is never shared. */
  const usedOwnMaterial = useRef(false);
  const fromAgent = async (goal: string, signal: AbortSignal): Promise<DraftCourse[] | null> => {
    const thread = await createThread("course", goal, null);
    setAgentThread(thread.id);
    const onAbort = () => stopRun(thread.id);
    signal.addEventListener("abort", onAbort);
    try {
      await askAgent({ surface: "course", scope: { web: "auto" }, question: goal, threadId: thread.id });
    } finally {
      signal.removeEventListener("abort", onAbort);
    }
    if (signal.aborted) throw new Error("stopped");
    const last = (await threadMessages(thread.id)).filter((m) => m.role === "tutor").at(-1);
    const proposal = last?.proposals?.find((p) => p.kind === "course");
    if (!last || !proposal || proposal.kind !== "course") return null;
    const draft = draftFromAgent(proposal);
    if (!draft) return null;
    await setProposalOutcome(last.id, proposal.id, "approved").catch(() => undefined);
    setSources((last.refs ?? []).flatMap((r) => (r.url ? [{ uri: r.url, title: r.title }] : [])));
    usedOwnMaterial.current = (last.refs ?? []).some((r) => r.label.startsWith("P")) || last.steps?.some((st) => /library|source|unit/i.test(st.tool ?? "")) === true;
    setAgentSteps(last.steps ?? []);
    return [draft];
  };

  /** Without the agent's proposal: Google Search for current, official material, then a drafted course with a level and hours. */
  const fromGoal = async (kernel: Kernel, goal: string, signal: AbortSignal) => {
    begin("search", "Searching the web");
    const research = await kernel.run(goalResearchTask(goal, today(), signal));
    if (research.status !== "done") return "queued" as const;
    const found = (research.groundingSources ?? []).filter((s) => /^https:\/\//i.test(s.uri)).slice(0, 12);
    finish("search", found.length ? `Searched the web: ${found.length} ${found.length === 1 ? "page" : "pages"}` : "Searched the web");
    setSources(found.map((s) => ({ uri: s.uri, ...(s.title ? { title: s.title } : {}) })));
    begin("draft", "Drafting units and topics");
    const result = await runStructured(kernel, goalDraftTask(goal, research.text, today(), signal), GoalDraftSchema);
    if (result.status === "queued") return "queued" as const;
    setTrace(result.runs.at(-1)?.trace ?? null);
    const [draft] = toDraftCourses(goalToSyllabus(result.value), { text: goal, today: today() });
    if (!draft) throw new Error("empty draft");
    const units = draft.units.map((u, i) => {
      const hours = result.value.units[i]?.hours;
      return hours !== undefined ? { ...u, hours } : u;
    });
    finish("draft", `Drafted ${units.length} ${units.length === 1 ? "unit" : "units"}`);
    return [{ ...draft, units, exams: [], level: result.value.level }];
  };

  const start = async () => {
    const kernel = trackedKernel();
    if (!kernel) return setError("AI is not set up in this build, so a course cannot be drafted yet.");
    const input: StartInput = kind === detected.kind ? detected : kind === "syllabus" ? { kind: "syllabus", text: text.trim() } : kind === "goal" ? { kind: "goal", goal: text.trim() } : { kind: "links", urls: findLinks(text), note: "" };
    if (input.kind === "links" && input.urls.length === 0) return setError("No web address was found in the box.");
    if (text.trim().length < (input.kind === "syllabus" ? 20 : 8)) return setError(input.kind === "syllabus" ? "Paste a bit more: a syllabus, a semester plan or a list of units." : "Say a bit more about what you want to learn.");
    setError(null);
    setCloudDown(false);
    setWork([]);
    setSources([]);
    setTrace(null);
    setAgentThread(null);
    setAgentSteps([]);
    usedOwnMaterial.current = false;
    setStep("working");
    const controller = new AbortController();
    abort.current = controller;
    try {
      const drafts =
        input.kind === "goal" ? ((await fromAgent(input.goal, controller.signal)) ?? (await fromGoal(kernel, input.goal, controller.signal))) : input.kind === "links" ? await fromLinks(kernel, input.urls, input.note, controller.signal) : await parse(kernel, input.text, controller.signal, "Reading your syllabus");
      if (drafts === "queued") {
        setError("You are offline and this needs the cloud. Try again when you are back online.");
        return setStep("start");
      }
      setCourses(drafts);
      setOrigin(input.kind === "syllabus" || usedOwnMaterial.current ? "pasted" : "web");
      setStep("review");
    } catch (e) {
      if (controller.signal.aborted) return setStep("start");
      setWork((w) => w.map((s) => (s.state === "running" ? { ...s, state: "failed" } : s)));
      console.warn("new course draft failed", e, (e as { issues?: unknown })?.issues ?? "", String((e as { rawText?: unknown })?.rawText ?? "").slice(0, 400));
      const message = e instanceof Error ? e.message : "";
      const down = !(e instanceof UserFacing) && (/OFFLINE|CLOUD_LIMIT|NEEDS/.test(message) || isCloudRefusal(message));
      setCloudDown(down);
      setError(down ? null : e instanceof UserFacing ? e.message : input.kind === "goal" ? "A course could not be drafted for that goal. Try saying it another way." : "The text could not be turned into a course. Try pasting just the part with the units, or in a plainer layout.");
      setStep("start");
    }
  };

  const create = async () => {
    const now = Date.now();
    const keyed = await uniqueCourseIds(await Promise.all(courses.map(withCatalogKeys)));
    const built = keyed.map((c) => toCourse(c, now, { where: "cloud", auto, enrichWithWeb: web }));
    await saveCourses(built, now);
    await db.kv.delete(SYLLABUS_DRAFT_KEY);
    // Units whose picked topics are all in the shared catalog are ready at once: no build, no cloud call.
    const store = getCatalog();
    let copied = 0;
    let queued = 0;
    for (const course of built) {
      const ready = store ? await copyReadyUnits(store, course) : new Set<string>();
      copied += ready.size;
      if (!auto) continue;
      const jobs = getJobs();
      for (const unit of course.units) {
        if (ready.has(unit.id)) continue;
        await jobs.enqueue({ id: buildJobId(course.id, unit.id), kind: "unit.build", where: "cloud", params: { courseId: course.id, unitId: unit.id, title: `${course.title}: ${unit.title}` } });
        queued++;
      }
    }
    // A course drafted from the web is shared as a catalog course, so others can start from it (titles only; best effort).
    const courseIO = origin === "web" ? getCatalogCourseIO() : null;
    if (courseIO) {
      for (const [i, c] of built.entries()) {
        const outline = outlineOf(keyed[i]!);
        if (outline) void publishCatalogCourse(courseIO, { title: c.title, level: c.level ?? "beginner", language: baseLanguage(c.language ?? "en") || "en", origin: "web", outline }).catch(() => undefined);
      }
    }
    const what = built.length === 1 ? "Course" : `${built.length} courses`;
    const readyLine = copied ? ` ${copied} ${copied === 1 ? "unit is" : "units are"} ready now.` : "";
    toast.success(`${what} added.${readyLine}${queued ? " Building the rest in the background." : ""}`);
    navigate(built.length === 1 ? `/course/${built[0]!.id}` : "/library?tab=courses");
  };

  const totalUnits = courses.reduce((n, c) => n + c.units.length, 0);
  const index = STEPS.findIndex((s) => s.id === (step === "working" ? "start" : step));
  const onDevice = kind === "syllabus" && getRuntimeState().device === "ready" && estimateTokens(text) <= 3000 && isEnglish(detectLanguage(text));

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

      {step === "start" && (
        <Reveal className="flex max-w-[760px] flex-col gap-3">
          <label htmlFor="new-course-box" className="text-small text-ink-2">
            What do you want to learn?
          </label>
          <div className="flex flex-col rounded-card border border-line bg-surface focus-within:border-ink">
            <textarea
              id="new-course-box"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void start();
              }}
              rows={6}
              placeholder={"A goal, a link to a syllabus or roadmap, or the syllabus itself.\nFor example: I want to build a multiplayer game in Unreal Engine 5.8"}
              className="resize-y rounded-t-card bg-transparent p-4 text-body text-ink outline-none"
            />
            <div className="flex flex-wrap items-center gap-2 border-t border-line px-3 py-2">
              <div role="radiogroup" aria-label="Read as" className="flex items-center gap-1">
                {(["goal", "links", "syllabus"] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    role="radio"
                    aria-checked={kind === k}
                    onClick={() => setKindChoice(k === detected.kind ? null : k)}
                    className={cn("h-8 rounded-full px-3 text-caption font-medium transition-colors pointer-coarse:h-11", kind === k ? "bg-ink text-paper" : "text-ink-2 hover:bg-surface-2")}
                  >
                    {KIND_LABEL[k]}
                  </button>
                ))}
              </div>
              <span className="hidden text-caption text-ink-2 sm:inline">{text.trim() ? KIND_HINT[kind] : "Picked from what you type."}</span>
              <label className={cn("ml-auto inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-caption text-ink-2 hover:bg-surface-2 pointer-coarse:h-11", loadingFile && "pointer-events-none opacity-60")}>
                <Paperclip aria-hidden="true" className="size-3.5" />
                {loadingFile ? fileProgress || "Reading…" : "File"}
                <input type="file" aria-label="Add a file or photo" accept=".txt,.md,.pdf,text/plain,application/pdf,image/*" className="sr-only" onChange={(e) => void loadFile(e.target.files?.[0], e.target)} />
              </label>
              <Button size="sm" onClick={() => void start()} disabled={text.trim().length < 8}>
                Make course
              </Button>
            </div>
          </div>
          {!text.trim() && (
            <div className="flex flex-wrap items-center gap-2" aria-label="Examples">
              {EXAMPLES.map((ex) => (
                <button key={ex} type="button" onClick={() => setText(ex)} className="rounded-full border border-line px-3 py-1 text-caption text-ink-2 hover:bg-surface-2 hover:text-ink">
                  {ex.replace(/^https:\/\//, "")}
                </button>
              ))}
            </div>
          )}
          {text.trim() && kind === "syllabus" && (
            <p className="text-caption text-ink-2">
              {!isEnglish(detectLanguage(text)) ? `Written in ${languageName(detectLanguage(text))}: read in the cloud, because on-device reading is in English.` : onDevice ? "Short enough to read on this device." : "Longer text is read in the cloud."}
            </p>
          )}
          {error && (
            <p role="alert" className="text-small text-danger">
              {error}
            </p>
          )}
          {cloudDown && <CloudUnreachable works="Your text is kept here. Come back to it when the cloud is reachable." onRetry={() => void start()} />}
        </Reveal>
      )}

      {step === "working" && (
        <Reveal className="flex max-w-[560px] flex-col gap-4" aria-label="Working">
          <p className="flex items-baseline gap-3 text-body">
            {kind === "goal" ? "Researching your goal" : kind === "links" ? "Reading your links" : "Reading your syllabus"}
            <span className="font-mono text-mono text-ink-2" aria-hidden="true">
              {seconds} s
            </span>
            <span className="text-small text-ink-2">{onDevice ? "On this device" : "In the cloud"}</span>
          </p>
          {agentRun && <StepTrace live={agentRun.steps} />}
          <ol role="status" aria-live="polite" className="flex flex-col gap-2">
            {work.map((s) => (
              <li key={s.id} className="flex items-center gap-2 text-small">
                {s.state === "running" ? <Loader2 aria-hidden="true" className="size-4 animate-spin text-ink-2" /> : s.state === "done" ? <Check aria-hidden="true" className="size-4 text-success" /> : <X aria-hidden="true" className="size-4 text-danger" />}
                <span className={s.state === "running" ? "text-ink" : "text-ink-2"}>{s.label}</span>
              </li>
            ))}
          </ol>
          <ShimmerLines lines={3} />
          <Button variant="outline" className="self-start" onClick={() => abort.current?.abort()}>
            Cancel
          </Button>
        </Reveal>
      )}

      {step === "review" && (
        <Reveal className="flex flex-col gap-6">
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-body text-ink-2">
              Found {courses.length} {courses.length === 1 ? "course" : "courses"} and {totalUnits} {totalUnits === 1 ? "unit" : "units"}. Change anything that is wrong.
            </p>
            {trace && <ResultChip trace={trace} />}
          </div>
          {sources.length > 0 && <SourceList sources={sources} />}
          {agentSteps.length > 0 && (
            <details className="group max-w-[760px]">
              <summary className="flex cursor-pointer list-none items-center gap-1.5 text-small text-ink-2 [&::-webkit-details-marker]:hidden">
                <ChevronRight aria-hidden="true" className="size-3.5 transition-transform group-open:rotate-90" />
                How it was researched
              </summary>
              <StepTrace steps={agentSteps} className="mt-2" />
            </details>
          )}
          {courses.map((course, ci) => (
            <CourseReview key={course.id} course={course} onChange={(next) => setCourses((all) => all.map((c, i) => (i === ci ? next : c)))} onRemove={() => setCourses((all) => all.filter((_, i) => i !== ci))} />
          ))}
          <div className="flex gap-3">
            <Button onClick={() => setStep("build")} disabled={courses.length === 0 || courses.some((c) => c.units.length === 0)}>
              Looks right
            </Button>
            <Button variant="ghost" onClick={() => setStep("start")}>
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
  const matches = useTopicMatches(course);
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
          <CatalogSummary course={course} state={matches} />
          <ol className="flex flex-col gap-2">
            {course.units.map((u, i) => (
              <UnitRow
                key={u.id}
                unit={u}
                index={i}
                count={course.units.length}
                dependsOnEarlier={(course.deps[u.id] ?? []).length > 0}
                state={matches}
                onRename={(title) => rename(i, title)}
                onTopics={(topics) => onChange({ ...course, units: course.units.map((x, k) => (k === i ? { ...x, topics } : x)) })}
                onMove={(d) => move(i, d)}
                onDelete={() => drop(i)}
              />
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
            Level
            <select
              value={course.level ?? "beginner"}
              onChange={(e) => onChange({ ...course, level: e.target.value as NonNullable<DraftCourse["level"]> })}
              className="h-10 rounded-control border border-line bg-paper px-3 text-ink pointer-coarse:h-11"
            >
              <option value="beginner">Beginner</option>
              <option value="intermediate">Intermediate</option>
              <option value="advanced">Advanced</option>
            </select>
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

/** The pages a draft rests on, collapsed behind a count, each a link that opens in a new tab. */
function SourceList({ sources }: { sources: DraftSource[] }) {
  return (
    <details className="group max-w-[760px]">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 text-small text-ink-2 [&::-webkit-details-marker]:hidden">
        <ChevronRight aria-hidden="true" className="size-3.5 transition-transform group-open:rotate-90" />
        Based on {sources.length} {sources.length === 1 ? "page" : "pages"}
      </summary>
      <ul className="mt-2 flex flex-wrap gap-2">
        {sources.map((s) => (
          <li key={s.uri}>
            <a href={s.uri} target="_blank" rel="noreferrer noopener" className="inline-flex max-w-[280px] items-center gap-1.5 rounded-full border border-line px-3 py-1 text-caption text-ink-2 hover:bg-surface-2 hover:text-ink">
              <span className="truncate">{s.title || host(s.uri)}</span>
              <ExternalLink aria-hidden="true" className="size-3 shrink-0" />
            </a>
          </li>
        ))}
      </ul>
    </details>
  );
}

export { NewCourse as Component };
