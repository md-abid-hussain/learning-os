import { runStructured } from "@learning-os/kernel";
import { buildJobId } from "./lib/jobId";
import { Check, ChevronRight, ExternalLink, Link2, Loader2, Paperclip, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { askAgent } from "@/agent/ask";
import { loadCourseDraft } from "@/agent/courseDraft";
import { createThread, setProposalOutcome, threadMessages, type StoredMessage } from "@/agent/history";
import { stopRun, useLiveRun } from "@/agent/live";
import { StepTrace } from "@/agent/ui/StepTrace";
import { toast } from "sonner";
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
import { classifyStart, draftFromAgent, estimateTokens, findLinks, goalDraftTask, GoalDraftSchema, goalResearchTask, goalToSyllabus, linkOutline, readLinkTask, SyllabusDraftSchema, syllabusTask, toCourse, toDraftCourses, type DraftCourse, type StartInput } from "./lib/syllabus";
import { saveCourses } from "./lib/store";
import { CatalogSummary, UnitRow } from "./TopicPicker";
import { COURSE_KINDS, type CatalogLevel, type CourseKind } from "@learning-os/schema";
import { KIND_LABELS, LEVEL_LABELS } from "@/features/courses/lib/model";
import { CatalogCards } from "@/features/courses/ui/CatalogCards";
import { PillChoice, SettingRow, Toggle } from "@/features/courses/ui/parts";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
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


type Step = "start" | "working" | "review" | "build";

type Kind = StartInput["kind"];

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
  useTitle("New course", "Courses");
  const box = useRef<HTMLTextAreaElement | null>(null);
  /** "Add link": a new line with https:// to type the address after. */
  const addLink = () => {
    setText((t) => (t.trim() ? `${t.replace(/\s+$/, "")}\nhttps://` : "https://"));
    requestAnimationFrame(() => {
      const el = box.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
  };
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
  // How it is built (design-approved.md §5): absent kind is guessed by the builder; diagrams auto; free pictures on.
  const [buildKind, setBuildKind] = useState<CourseKind | null>(null);
  const [level, setLevel] = useState<CatalogLevel>("beginner");
  const [diagrams, setDiagrams] = useState<"auto" | "off">("auto");
  const [freePictures, setFreePictures] = useState(true);
  const setLevelAll = (l: CatalogLevel) => {
    setLevel(l);
    setCourses((all) => all.map((c) => ({ ...c, level: l })));
  };
  /** New drafts take the level they came with (a goal can say), else the one picked here. */
  const showDrafts = (drafts: DraftCourse[]) => {
    const l = drafts[0]?.level ?? level;
    setLevel(l);
    setCourses(drafts.map((d) => ({ ...d, level: l })));
  };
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
      showDrafts([draft]);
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
      showDrafts([draftFromCatalogCourse(c)]);
      if (c.kind && (COURSE_KINDS as readonly string[]).includes(c.kind)) setBuildKind(c.kind as CourseKind);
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
    // One proposal per course: a goal that names several subjects (a semester's modules) comes back as several courses.
    const proposals = (last?.proposals ?? []).flatMap((p) => (p.kind === "course" ? [p] : []));
    if (!last || proposals.length === 0) return null;
    const drafts = proposals.flatMap((p) => {
      const d = draftFromAgent(p);
      return d ? [d] : [];
    });
    if (drafts.length === 0) return null;
    await Promise.all(proposals.map((p) => setProposalOutcome(last.id, p.id, "approved").catch(() => undefined)));
    setSources((last.refs ?? []).flatMap((r) => (r.url ? [{ uri: r.url, title: r.title }] : [])));
    usedOwnMaterial.current = (last.refs ?? []).some((r) => r.label.startsWith("P")) || last.steps?.some((st) => /library|source|unit/i.test(st.tool ?? "")) === true;
    setAgentSteps(last.steps ?? []);
    return drafts;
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
    const drafts = toDraftCourses(goalToSyllabus(result.value), { text: goal, today: today() });
    if (drafts.length === 0) throw new Error("empty draft");
    // One course per subject the goal named; each keeps its own level and the hours of its own units.
    const courses = drafts.map((draft, ci) => {
      const planned = result.value.courses[ci];
      const units = draft.units.map((u, i) => {
        const hours = planned?.units[i]?.hours;
        return hours !== undefined ? { ...u, hours } : u;
      });
      return { ...draft, units, exams: [], level: planned?.level ?? "beginner" };
    });
    const unitCount = courses.reduce((n, c) => n + c.units.length, 0);
    finish("draft", `Drafted ${courses.length > 1 ? `${courses.length} courses, ` : ""}${unitCount} ${unitCount === 1 ? "unit" : "units"}`);
    return courses;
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
      showDrafts(drafts);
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

  const canAdd = courses.length > 0 && !courses.some((c) => c.units.length === 0);
  const create = async (auto: boolean) => {
    const now = Date.now();
    const keyed = await uniqueCourseIds(await Promise.all(courses.map(withCatalogKeys)));
    const prefs = { where: "cloud" as const, auto, enrichWithWeb: false, ...(buildKind ? { kind: buildKind } : {}), diagrams, freePictures };
    const built = keyed.map((c) => toCourse(c, now, prefs));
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
        if (outline) void publishCatalogCourse(courseIO, { title: c.title, level: c.level ?? "beginner", language: baseLanguage(c.language ?? "en") || "en", ...(buildKind ? { kind: buildKind } : {}), origin: "web", outline }).catch(() => undefined);
      }
    }
    const what = built.length === 1 ? "Course" : `${built.length} courses`;
    const readyLine = copied ? ` ${copied} ${copied === 1 ? "unit is" : "units are"} ready now.` : "";
    toast.success(`${what} added.${readyLine}${queued ? " Building the rest in the background." : ""}`);
    navigate(built.length === 1 ? `/course/${built[0]!.id}` : "/courses");
  };

  const totalUnits = courses.reduce((n, c) => n + c.units.length, 0);
  const onDevice = kind === "syllabus" && getRuntimeState().device === "ready" && estimateTokens(text) <= 3000 && isEnglish(detectLanguage(text));
  const settings = (
    <BuildSettings kind={buildKind} onKind={setBuildKind} level={level} onLevel={setLevelAll} diagrams={diagrams} onDiagrams={setDiagrams} pictures={freePictures} onPictures={setFreePictures} />
  );

  return (
    <div className="mx-auto flex w-full max-w-form flex-col gap-7">
      <header className="flex flex-col gap-1">
        <h1 className="text-h1 font-semibold">New course</h1>
        {step === "review" && (
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-small text-ink-2">
            <span>
              {courses.length > 1 ? `${courses.length} courses, ` : ""}
              {totalUnits} {totalUnits === 1 ? "unit" : "units"}. Pick the topics to build.
            </span>
            {trace && <ResultChip trace={trace} />}
          </p>
        )}
      </header>

      {step === "start" && (
        <>
          <section aria-label="Plan a course" className="flex flex-col gap-2">
            <label htmlFor="new-course-box" className="sr-only">
              What do you want to learn
            </label>
            <div className="rounded-[12px] border border-line shadow-[0_1px_2px_rgb(16_17_20/0.05)] focus-within:border-ink">
              <textarea
                id="new-course-box"
                ref={box}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void start();
                }}
                rows={3}
                placeholder="Describe a goal, paste a syllabus, or add links and files"
                className="block w-full resize-none bg-transparent px-4 pb-1 pt-3.5 text-[15px] leading-[22px] text-ink outline-none placeholder:text-ink-2"
              />
              <div className="flex flex-wrap items-center gap-1.5 pb-2.5 pl-3 pr-2.5 pt-2">
                <button type="button" onClick={addLink} className="inline-flex h-[30px] items-center gap-1.5 whitespace-nowrap rounded-[7px] border border-line bg-surface px-2.5 text-small text-ink-2 hover:bg-surface-2 hover:text-ink">
                  <Link2 aria-hidden="true" className="size-3.5" />
                  Add link
                </button>
                <label className={cn("inline-flex h-[30px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[7px] border border-line bg-surface px-2.5 text-small text-ink-2 focus-within:border-ink hover:bg-surface-2 hover:text-ink", loadingFile && "pointer-events-none opacity-60")}>
                  <Paperclip aria-hidden="true" className="size-3.5" />
                  {loadingFile ? fileProgress || "Reading…" : "Add file"}
                  <input type="file" aria-label="Add a file or photo" accept=".txt,.md,.pdf,text/plain,application/pdf,image/*" className="sr-only" onChange={(e) => void loadFile(e.target.files?.[0], e.target)} />
                </label>
                <span className="flex-1" />
                <Button onClick={() => void start()} disabled={text.trim().length < 8}>
                  Plan the course
                </Button>
              </div>
            </div>
            {text.trim() && kind === "syllabus" && !isEnglish(detectLanguage(text)) && (
              <p className="text-caption text-ink-2">Written in {languageName(detectLanguage(text))}: read in the cloud, because on-device reading is in English.</p>
            )}
            {error && (
              <p role="alert" className="text-small text-danger">
                {error}
              </p>
            )}
            {cloudDown && <CloudUnreachable works="Your text is kept here. Come back to it when the cloud is reachable." onRetry={() => void start()} />}
          </section>

          {settings}

          <CatalogCards title="Or start from the catalog" headingId="from-the-catalog" variant="compact" />
        </>
      )}

      {step === "working" && (
        <section aria-label="Working" className="flex max-w-[640px] flex-col gap-4 rounded-[12px] border border-line bg-surface px-4 py-4">
          <p className="flex flex-wrap items-baseline gap-x-3 text-body font-medium">
            {kind === "goal" ? "Researching your goal" : kind === "links" ? "Reading your links" : "Reading your syllabus"}
            <span className="text-small font-normal tabular-nums text-ink-2" aria-hidden="true">
              {seconds} s
            </span>
            <span className="text-small font-normal text-ink-2">{onDevice ? "On this device" : "In the cloud"}</span>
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
          <div>
            <Button variant="outline" onClick={() => abort.current?.abort()}>
              Cancel
            </Button>
          </div>
        </section>
      )}

      {step === "review" && (
        <>
          {(sources.length > 0 || agentSteps.length > 0) && (
            <div className="flex flex-col gap-2">
              {sources.length > 0 && <SourceList sources={sources} />}
              {agentSteps.length > 0 && (
                <details className="group">
                  <summary className="flex w-fit cursor-pointer list-none items-center gap-1.5 text-small text-ink-2 hover:text-ink [&::-webkit-details-marker]:hidden">
                    <ChevronRight aria-hidden="true" className="size-3.5 transition-transform group-open:rotate-90" />
                    How it was researched
                  </summary>
                  <StepTrace steps={agentSteps} className="mt-2" />
                </details>
              )}
            </div>
          )}
          {courses.map((course, ci) => (
            <CourseReview key={course.id} course={course} onChange={(next) => setCourses((all) => all.map((c, i) => (i === ci ? next : c)))} onRemove={() => setCourses((all) => all.filter((_, i) => i !== ci))} />
          ))}
          {settings}
          <section aria-label="Add the course" className="flex flex-col gap-3">
            <p className="text-caption text-ink-2">
              Topics ready now are copied at once. About {CALLS_PER_UNIT} cloud calls for each unit that is written; {allowance.left} left today. Builds run while a tab is open.
              {origin === "web" ? " The outline (titles only) is shared in the catalog so others can start from it." : ""}
            </p>
            <OfflineNotice doing="Building units" then="You can still add the course now and build a unit when you are back online." />
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={() => void create(true)} disabled={!canAdd}>
                Build course
              </Button>
              <Button variant="outline" onClick={() => void create(false)} disabled={!canAdd}>
                Add without building
              </Button>
              <Button variant="ghost" onClick={() => setStep("start")}>
                Back
              </Button>
            </div>
          </section>
        </>
      )}
    </div>
  );
}

const KINDS: readonly { value: CourseKind; label: string }[] = COURSE_KINDS.map((k) => ({ value: k, label: KIND_LABELS[k] }));
const LEVELS: readonly { value: CatalogLevel; label: string }[] = (["beginner", "intermediate", "advanced"] as const).map((l) => ({ value: l, label: LEVEL_LABELS[l] }));
const DIAGRAMS: readonly { value: "auto" | "off"; label: string }[] = [
  { value: "auto", label: "Auto" },
  { value: "off", label: "Off" },
];

/** "How it is built" (design-approved.md §5): kind, level, diagrams and free pictures, one panel of rows. */
function BuildSettings(p: {
  kind: CourseKind | null;
  onKind: (k: CourseKind) => void;
  level: CatalogLevel;
  onLevel: (l: CatalogLevel) => void;
  diagrams: "auto" | "off";
  onDiagrams: (d: "auto" | "off") => void;
  pictures: boolean;
  onPictures: (v: boolean) => void;
}) {
  return (
    <section aria-labelledby="how-it-is-built" className="flex flex-col gap-3.5">
      <h2 id="how-it-is-built" className="text-h3 font-semibold">
        How it is built
      </h2>
      <div className="divide-y divide-line overflow-hidden rounded-[12px] border border-line">
        <SettingRow label="Kind of course" hint="Sets the practice: code to run, worked maths, speaking, or steps to do.">
          <PillChoice label="Kind of course" value={p.kind} options={KINDS} onChange={p.onKind} />
        </SettingRow>
        <SettingRow label="Level" hint="You can change it for each unit later.">
          <Segmented label="Level" value={p.level} options={LEVELS} onChange={p.onLevel} />
        </SettingRow>
        <SettingRow label="Diagrams" hint="Auto draws one only where a picture explains it faster, at most 3 a unit.">
          <Segmented label="Diagrams" value={p.diagrams} options={DIAGRAMS} onChange={p.onDiagrams} />
        </SettingRow>
        <SettingRow label="Pictures from free sources" hint="Public domain and openly licensed images from Wikimedia Commons and Openverse, credited, kept for offline.">
          <Toggle checked={p.pictures} onChange={p.onPictures} label="Pictures from free sources" />
        </SettingRow>
      </div>
    </section>
  );
}

function CourseReview({ course, onChange, onRemove }: { course: DraftCourse; onChange: (c: DraftCourse) => void; onRemove: () => void }) {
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
  const field = "h-8 rounded-[8px] border border-line bg-surface px-2.5 text-body text-ink focus:border-ink focus:outline-none";

  return (
    <section aria-label={course.title} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className="min-w-[240px] flex-1">
          <span className="sr-only">Course title</span>
          <input value={course.title} onChange={(e) => onChange({ ...course, title: e.target.value })} maxLength={120} className="h-9 w-full rounded-[8px] border border-transparent bg-transparent px-1.5 text-h2 font-semibold hover:border-line focus:border-ink focus:outline-none" />
        </label>
        <Button variant="ghost" onClick={onRemove}>
          Remove course
        </Button>
      </div>
      <CatalogSummary course={course} state={matches} />
      <ol aria-label={`Units of ${course.title}`} className="divide-y divide-line rounded-[12px] border border-line bg-surface">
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
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-small text-ink-2">
        <label className="flex items-center gap-2">
          Language
          <select value={course.language} onChange={(e) => onChange({ ...course, language: e.target.value })} className={field}>
            {LANGUAGES.some((l) => l.code === course.language) ? null : <option value={course.language}>{languageName(course.language)}</option>}
            {LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.name}
              </option>
            ))}
          </select>
          {!isEnglish(course.language) && <span className="text-caption">Uses the cloud</span>}
        </label>
        <label className="flex items-center gap-2">
          Exam date
          <input
            type="date"
            value={exam?.date ?? ""}
            onChange={(e) => onChange({ ...course, exams: e.target.value ? [{ unitIds: course.units.map((u) => u.id), date: e.target.value, label: exam?.label }, ...course.exams.slice(1)] : course.exams.slice(1) })}
            className={field}
          />
        </label>
        {course.exams.length > 1 ? <span>Also: {course.exams.slice(1).map((e) => `${e.label ?? "Exam"} ${e.date}`).join(", ")}</span> : null}
      </div>
    </section>
  );
}

/** The pages a draft rests on, collapsed behind a count, each a link that opens in a new tab. */
function SourceList({ sources }: { sources: DraftSource[] }) {
  return (
    <details className="group">
      <summary className="flex w-fit cursor-pointer list-none items-center gap-1.5 text-small text-ink-2 hover:text-ink [&::-webkit-details-marker]:hidden">
        <ChevronRight aria-hidden="true" className="size-3.5 transition-transform group-open:rotate-90" />
        Based on {sources.length} {sources.length === 1 ? "page" : "pages"}
      </summary>
      <ul className="mt-2 flex flex-wrap gap-2">
        {sources.map((s) => (
          <li key={s.uri}>
            <a href={s.uri} target="_blank" rel="noreferrer noopener" className="inline-flex h-7 max-w-[280px] items-center gap-1.5 rounded-[6px] border border-line px-2.5 text-caption text-ink-2 hover:bg-surface-2 hover:text-ink">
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
