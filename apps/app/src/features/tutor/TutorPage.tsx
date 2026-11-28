import type { TutorMode } from "@learning-os/kernel";
import type { Trace } from "@learning-os/kernel";
import { CloudUnreachable } from "@/components/ui/cloud-unreachable";
import { cloudDidNotAnswer } from "@/kernel/fallbackNote";
import { ArrowUp, BookMarked, Check, ChevronDown, Globe, Headphones, RotateCw, Square, Trash2 } from "lucide-react";
import { DropdownMenu, Popover } from "radix-ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import type { Proposal } from "@learning-os/schema";
import { LiveAnswer, ProposalCard, RefChips, StepTrace } from "@/agent";
import { linkRefs } from "@/agent/ui/Answer";
import { approveProposal } from "@/agent/proposals";
import { setProposalOutcome } from "@/agent/history";
import { ShimmerLines, StreamText } from "@/components/fx";
import { Markdown } from "@/components/content/Markdown";
import { StoredSearchSuggestions } from "@/components/SearchSuggestions";
import { Button } from "@/components/ui/button";
import { OfflineNotice } from "@/components/ui/offline-notice";
import { useRuntime } from "@/kernel/runtime";
import { db } from "@/data/db";
import { ResultChip } from "@/features/route";
import { MicButton } from "@/features/voice/MicButton";
import { insertDictated } from "@/features/voice/lib/dictation";
import { reasonSentence } from "@/features/route/model";
import { isEnglish } from "@/kernel/tutor/tutorTasks";
import { detectConfidently, detectLanguage, langAttrs } from "@/lib/language";
import { useMotion } from "@/lib/motion";
import { useTitle } from "@/lib/useTitle";
import { cn } from "@/lib/utils";
import { VisualBlocks } from "@/visuals/VisualBlocks";
import { useLiveQuery } from "dexie-react-hooks";
import { dedupeCitations, stripCitationMarks } from "@/features/library/lib/ask";
import { useAnnounceStream } from "@/kernel/live";
import { showOfflineNotice } from "./lib/notice";
import { useTutor, type StoredMessage } from "./lib/useTutor";
import { MODE_INFO, VISUAL_KINDS, type VisualKind } from "./lib/turn";
import { scopeSentence } from "./lib/scope";

const MODES = Object.keys(MODE_INFO) as TutorMode[];
/** The one action shown on every answer; everything else is in the "Make…" menu. */
const PRIMARY: VisualKind = "diagram";
const MENU_ACTIONS: VisualKind[] = ["cards", "quiz", "table", "steps"];
/** The advanced visuals, in the same menu below a divider. */
const MORE_ACTIONS: VisualKind[] = ["plot", "geometry", "code", "mermaid", "sim"];
const menuItem = "flex h-9 cursor-pointer select-none items-center rounded-control px-3 text-small outline-none data-[disabled]:opacity-50 data-[highlighted]:bg-surface-2";

/** Lite trace as a Trace-shaped chip input: enough for the route chip on a saved answer. */
function chipTrace(m: StoredMessage, language?: string): Trace | null {
  if (!m.trace) return null;
  // The saved trace does not keep why the cloud was needed. A cloud answer in a course taught in another language needed the cloud
  // for that language (the turn carries `non-english`), so the reason line says so instead of the generic one.
  const needs: Trace["needs"] = m.trace.target === "cloud" && m.trace.reason === "needs-cloud-capability" && language && !isEnglish(language) ? ["non-english"] : undefined;
  return { ...(needs ? { needs } : {}), taskId: m.taskId ?? m.id, kind: "tutor.turn", target: m.trace.target, plannedTarget: m.trace.target, mode: "PREFER_ON_DEVICE", modelClass: m.trace.target === "device" ? "device" : "cloudSmart", reason: m.trace.reason as Trace["reason"], chunked: false, fellBack: false, startedAt: m.createdAt, firstChunkMs: null, latencyMs: m.trace.latencyMs ?? 0, inTokensEst: 0, outTokensEst: 0 };
}

/** The course tutor: four modes, what it can see, a web switch, cited answers that can be drawn, per-message route and "run the other way". */
export function Component() {
  const { courseId = null } = useParams();
  const course = useLiveQuery(async () => (courseId ? ((await db.courses.get(courseId)) ?? null) : null), [courseId]);
  const tutor = useTutor(courseId);
  const { device } = useRuntime();
  useTitle(course ? `Tutor · ${course.title}` : "Tutor");
  const [draft, setDraft] = useState("");
  const [armed, setArmed] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const { full } = useMotion();
  const busy = tutor.pending?.phase === "searching" || tutor.pending?.phase === "answering";

  useEffect(() => {
    // A block body: an effect must return nothing or a cleanup, and newer browsers return a promise from scrollIntoView.
    end.current?.scrollIntoView({ block: "end", behavior: full ? "smooth" : "auto" });
  }, [tutor.messages.length, tutor.pending]);

  // The answer streams in word by word, so the conversation is not a live region (a screen reader would read every word).
  useAnnounceStream(busy, "The tutor is working on it.", tutor.pending?.phase === "failed" ? "The tutor could not answer." : "The tutor has answered.");

  const starters = useMemo(() => {
    const titles = [...tutor.titles.values()];
    return titles.slice(0, 3).map((t) => ({ mode: "explain" as TutorMode, text: `Explain ${t.toLowerCase()} to me` }));
  }, [tutor.titles]);

  const submit = () => {
    const text = draft.trim();
    if (!text || busy) return;
    setDraft("");
    void tutor.send(text);
  };

  return (
    <div className="touch-44 mx-auto flex min-h-[calc(100dvh-10rem)] max-w-[820px] flex-col gap-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-h1">Tutor</h1>
          <p className="text-small text-ink-2">
            {courseId ? (
              <>
                Reads <Link to={`/course/${courseId}`} className="-my-3 inline-block py-3 underline underline-offset-2">{course?.title ?? "this course"}</Link>
              </>
            ) : (
              "Reads everything you have added"
            )}
            {tutor.titles.size > 0 ? `: ${scopeSentence(tutor.titles.keys(), tutor.choices)}` : ""}
          </p>
        </div>
        <div className="flex items-center gap-1 max-sm:-ml-3">
          <Button variant="ghost" size="sm" asChild>
            <Link to={courseId ? `/course/${courseId}/audio` : "/audio"}>
              <Headphones aria-hidden="true" className="size-4" /> Listen
            </Link>
          </Button>
        {tutor.messages.length > 0 && (
          // Clearing deletes the conversation, so it asks twice, like Remove card.
          <Button variant="ghost" size="sm" className={cn("min-w-[8.25rem] justify-center", armed && "text-danger")} onClick={() => (armed ? (setArmed(false), void tutor.clear()) : setArmed(true))} onBlur={() => setArmed(false)}>
            <Trash2 aria-hidden="true" className="size-4" /> {armed ? "Sure? Clear it" : "Clear"}
          </Button>
        )}
        </div>
      </header>

      <div role="radiogroup" aria-label="Tutor mode" className={cn("flex flex-wrap gap-2 transition-opacity", !tutor.modeReady && "opacity-0")}>
        {MODES.map((m) => (
          <button key={m} type="button" role="radio" aria-checked={tutor.mode === m} title={MODE_INFO[m].hint} onClick={() => tutor.setMode(m)} className={cn("h-10 rounded-full px-4 text-small font-medium transition-colors", tutor.mode === m ? "bg-ink text-paper" : "border border-line hover:bg-surface-2")}>
            {MODE_INFO[m].label}
          </button>
        ))}
      </div>
      <p className={cn("-mt-2 text-small text-ink-2 transition-opacity", !tutor.modeReady && "opacity-0")}>{MODE_INFO[tutor.mode].hint}.</p>

      <section aria-label="Conversation" className="flex flex-1 flex-col gap-5 pb-4">
        {tutor.loaded && tutor.messages.length === 0 && !tutor.pending && (
          <div className="flex flex-col gap-3 rounded-card border border-dashed border-line p-6">
            <p className="text-body text-ink-2">
              {tutor.titles.size === 0 ? "Nothing added yet, so the tutor answers from the web and what it knows. Build a unit or add a source to study from your own material." : "Ask about anything in this course. Answers cite the passages they came from, and you can turn any answer into a diagram, flashcards or a quiz."}
            </p>
            {starters.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {starters.map((s) => (
                  <button key={s.text} type="button" onClick={() => void tutor.send(s.text)} className="h-10 rounded-full border border-line bg-surface px-4 text-small hover:bg-surface-2">
                    {s.text}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {tutor.messages.map((m) => (m.role === "user" ? <UserBubble key={m.id} text={m.text} /> : <TutorMessage key={m.id} message={m} titles={tutor.titles} tutor={tutor} courseLanguage={course?.course?.language} />))}

        {tutor.recorded && !busy && (
          <div className="flex flex-col gap-1 text-caption text-ink-2" aria-live="polite">
            {tutor.recorded.items.map((i, n) => (
              <p key={i.eventId} className="flex flex-wrap items-center gap-x-2">
                <span>
                  {i.undone ? "Undone" : "Saved to your progress"}: {i.title} ({i.undone ? "not counted" : i.correct ? "right" : "missed, now a card"})
                </span>
                {!i.undone && (
                  <button type="button" onClick={() => void tutor.undo(n)} className="rounded-control px-1.5 py-0.5 text-ink underline underline-offset-2 hover:bg-surface-2">
                    Not right? Undo
                  </button>
                )}
              </p>
            ))}
          </div>
        )}

        {tutor.pending?.phase === "searching" && (
          <div>
            <p className="mb-2 text-small text-ink-2">Looking through the course…</p>
            <ShimmerLines lines={2} />
          </div>
        )}
        {tutor.pending?.phase === "answering" && tutor.pending.steps && <LiveAnswer steps={tutor.pending.steps} text={tutor.pending.text} />}
        {tutor.pending?.phase === "answering" && !tutor.pending.steps && (
          <div className="flex flex-col gap-2">
            <p className="text-small text-ink-2">
              {tutor.pending.fellBack ? cloudDidNotAnswer("Thinking") : tutor.pending.target === "device" ? "Thinking on this device…" : "Asking the cloud…"} Read {tutor.pending.sources} passages.
            </p>
            {tutor.pending.text ? (
              <div className="whitespace-pre-wrap text-body leading-7">
                <StreamText text={tutor.pending.text} />
              </div>
            ) : (
              <ShimmerLines lines={3} />
            )}
          </div>
        )}
        {tutor.pending?.phase === "failed" && (tutor.pending.cloud ? <CloudUnreachable works="Your library and the on-device tutor still work. Ask again when you like." /> : <p className="rounded-card border border-line p-4 text-danger">{tutor.pending.reason}</p>)}
        {/* The composer is sticky: stop scrolling above it, so the last answer and its actions are not hidden behind it. */}
        <div ref={end} className="scroll-mb-56 sm:scroll-mb-44" />
      </section>

      <form
        className="sticky bottom-[calc(76px+env(safe-area-inset-bottom)+0.75rem)] flex flex-col gap-2 rounded-sheet border border-line bg-surface p-3 shadow-float sm:bottom-3 focus-within:outline-2 focus-within:outline-offset-2 focus-within:[outline-color:var(--cloud)]"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {showOfflineNotice(device, tutor.pending?.phase) && <OfflineNotice doing="Answering from the cloud" then="Ask again when you are back online." />}
        <label htmlFor="tutor-q" className="sr-only">
          Message the tutor
        </label>
        <textarea
          id="tutor-q"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
          rows={2}
          maxLength={4000}
          placeholder={tutor.mode === "check" ? "Paste or type your working…" : tutor.mode === "quiz" ? "Say what to be quizzed on, or just say go…" : "Ask the tutor…"}
          className="resize-none bg-transparent px-2 py-1 text-body outline-none"
        />
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={tutor.web}
            onClick={() => tutor.toggleWeb(!tutor.web)}
            title={tutor.web ? "The tutor searches the web when your course does not cover the question" : "The tutor stays with your course and its own knowledge"}
            className={cn("inline-flex h-10 items-center gap-1.5 rounded-full border px-3.5 text-small font-medium transition-colors", tutor.web ? "border-transparent bg-cloud-soft text-cloud" : "border-line text-ink-2 hover:bg-surface-2 hover:text-ink")}
          >
            <Globe aria-hidden="true" className="size-4" /> Web: {tutor.web ? "auto" : "off"}
          </button>
          <SourcePins tutor={tutor} />
          </div>
          <div className="flex items-center gap-2">
            <MicButton label="Speak to the tutor" language={course?.course?.language} field={{ value: draft, set: setDraft }} />
            {busy ? (
              <Button type="button" variant="outline" size="icon" onClick={tutor.stop} aria-label="Stop">
                <Square aria-hidden="true" className="size-4" />
              </Button>
            ) : (
              <Button type="submit" size="icon" disabled={!draft.trim()} aria-label="Send">
                <ArrowUp aria-hidden="true" className="size-5" />
              </Button>
            )}
          </div>
        </div>
      </form>
    </div>
  );
}

function UserBubble({ text }: { text: string }) {
  return <p className="max-w-[85%] self-end whitespace-pre-wrap rounded-sheet bg-ink px-4 py-2.5 text-body text-paper">{text}</p>;
}

function TutorMessage({ message, titles, tutor, courseLanguage }: { message: StoredMessage; titles: Map<string, string>; tutor: ReturnType<typeof useTutor>; courseLanguage?: string }) {
  const trace = chipTrace(message, detectConfidently(message.text) ?? courseLanguage);
  // An answer from the study agent: its steps and citations replace the route chip and the passage count (S4).
  const agent = message.trace?.reason === "agent";
  const navigate = useNavigate();
  const decide = async (proposal: Proposal, choice: "approve" | "dismiss", edited?: Proposal) => {
    if (choice === "dismiss") return setProposalOutcome(message.id, proposal.id, "dismissed");
    try {
      const done = await approveProposal(edited ?? proposal, message.refs ?? []);
      await setProposalOutcome(message.id, proposal.id, edited ? "edited" : "approved", edited ?? {});
      toast.success(done.done);
      if (done.navigate) navigate(done.navigate);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "That did not work.");
    }
  };
  const citations = dedupeCitations(message.citations);
  const [making, setMaking] = useState<VisualKind | null>(null);
  const [failed, setFailed] = useState(false);
  const [other, setOther] = useState<{ running: boolean; text: string; trace?: Trace; failed?: boolean } | null>(null);
  const flip = message.trace?.target === "device" ? "cloud" : "this device";
  // The second answer streams in, so it is not a live region; its start and end are spoken once.
  useAnnounceStream(other?.running === true, `Running it on ${flip}.`, "The second answer is ready.");

  const draw = async (kind: VisualKind) => {
    setMaking(kind);
    setFailed(false);
    const r = await tutor.visualize(message, kind);
    setMaking(null);
    if (r === "failed") setFailed(true);
  };
  const rerun = async () => {
    setOther({ running: true, text: "" });
    try {
      const r = await tutor.runOther(message, (c) => setOther((o) => ({ running: true, text: (o?.text ?? "") + c })));
      setOther(r && r.status === "done" ? { running: false, text: r.text, trace: r.trace } : { running: false, text: "", failed: true });
    } catch {
      setOther({ running: false, text: "", failed: true });
    }
  };

  return (
    <article {...langAttrs(detectLanguage(message.text))} className="flex flex-col gap-3">
      {agent ? (
        <>
          {message.text && (
            <div className="text-body leading-7">
              <Markdown>{linkRefs(message.text, message.refs ?? [], `sources-${message.id}`)}</Markdown>
            </div>
          )}
          {(message.proposals ?? []).map((p) => (
            <ProposalCard key={p.id} proposal={p} onDecide={(choice, edited) => decide(p, choice, edited)} />
          ))}
        </>
      ) : (
        <div className="text-body leading-7">
          <Markdown>{stripCitationMarks(message.text)}</Markdown>
        </div>
      )}
      {message.blocks.length > 0 && <VisualBlocks input={{ v: 1, blocks: message.blocks }} />}
      {agent && <RefChips refs={message.refs ?? []} messageId={message.id} />}
      {(message.citations.some((c) => c.webUrl) || (agent && (message.refs ?? []).some((r) => r.url))) && <StoredSearchSuggestions id={message.id} />}
      {agent && <StepTrace steps={message.steps} latencyMs={message.trace?.latencyMs} />}
      {!agent && citations.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Sources">
          {citations.map((c, i) => (
            <li key={c.passageId}>
              {c.webUrl ? (
                <a href={c.webUrl} target="_blank" rel="noreferrer noopener" className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line px-3 text-small hover:bg-surface-2">
                  <Globe aria-hidden="true" className="size-3.5" /> {c.quote.slice(0, 32)}
                </a>
              ) : (
                <Popover.Root>
                  <Popover.Trigger className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line px-3 text-small hover:bg-surface-2">
                    <span className="font-medium">{i + 1}</span> {(titles.get(c.sourceId) ?? "Course").slice(0, 28)}
                    <span className="sr-only">, open the passage</span>
                  </Popover.Trigger>
                  <Popover.Portal>
                    <Popover.Content sideOffset={8} className="z-50 max-w-[420px] rounded-card border border-line bg-surface p-4 text-small shadow-float">
                      <div className="mb-1 font-medium">{titles.get(c.sourceId) ?? "Course"}</div>
                      <p className="whitespace-pre-wrap text-ink-2">{c.quote}</p>
                    </Popover.Content>
                  </Popover.Portal>
                </Popover.Root>
              )}
            </li>
          ))}
        </ul>
      )}
      {message.partlyUnverified && <p className="text-small text-warn">Partly unverified: some of this has no citation, or cited something that was not sent. Check it against your material.</p>}
      <div className={cn("flex flex-wrap items-center gap-2", agent && "hidden")}>
        {trace && <ResultChip trace={trace} />}
        {message.trace?.passageCount !== undefined && message.trace.passageCount > 0 && (
          <span className="text-small text-ink-2" title={reasonSentence({ target: trace?.target ?? "cloud", reason: trace?.reason ?? "set-to-cloud", needs: trace?.needs })}>
            used {message.trace.passageCount} passages{message.trace.sourceTitles?.[0] ? ` from ${message.trace.sourceTitles[0]}${message.trace.sourceTitles.length > 1 ? ` and ${message.trace.sourceTitles.length - 1} more` : ""}` : ""}
          </span>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" disabled={making !== null} onClick={() => void draw(PRIMARY)}>
          {making === PRIMARY ? "Drawing…" : VISUAL_KINDS[PRIMARY].label}
        </Button>
        <DropdownMenu.Root modal={false}>
          <DropdownMenu.Trigger asChild>
            <Button variant="outline" size="sm" disabled={making !== null} aria-label="Make something else from this answer">
              {making !== null && making !== PRIMARY ? "Making…" : "Make…"} <ChevronDown aria-hidden="true" className="!size-4" />
            </Button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content align="start" sideOffset={6} className="touch-44 z-50 w-56 rounded-card border border-line bg-surface p-1.5 shadow-float">
              {MENU_ACTIONS.map((k) => (
                <DropdownMenu.Item key={k} className={menuItem} onSelect={() => void draw(k)}>
                  {VISUAL_KINDS[k].label}
                </DropdownMenu.Item>
              ))}
              <DropdownMenu.Separator className="my-1 h-px bg-line" />
              {MORE_ACTIONS.map((k) => (
                <DropdownMenu.Item key={k} className={menuItem} onSelect={() => void draw(k)}>
                  {VISUAL_KINDS[k].label}
                </DropdownMenu.Item>
              ))}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
        {!agent && <Button variant="ghost" size="sm" disabled={!message.taskId || other?.running} onClick={() => void rerun()} title={message.taskId ? undefined : "Only answers from this visit can be run again"}>
          <RotateCw aria-hidden="true" className={cn("size-3.5", other?.running && "animate-spin")} /> Run on {flip}
        </Button>}
      </div>
      {failed && <p className="text-small text-ink-2">That could not be drawn. The written answer still stands. Try again, or a different kind.</p>}
      {other && (other.text || other.running || other.failed) && (
        <div className="flex flex-col gap-2 rounded-card border border-dashed border-line p-4">
          <div className="text-small font-medium text-ink-2">The same question, on {flip}</div>
          {other.running && !other.text && <ShimmerLines lines={2} />}
          {other.text && <div className="text-small leading-6"><Markdown>{stripCitationMarks(other.text)}</Markdown></div>}
          {other.trace && <ResultChip trace={other.trace} className="self-start" />}
          {other.failed && <p className="text-small text-danger">That did not run. {flip === "cloud" ? "Check the connection." : "The device model may not be ready."}</p>}
        </div>
      )}
    </article>
  );
}

/** Pin sources to this conversation: with any pinned, the tutor reads only those. The list is behind the pill. */
function SourcePins({ tutor }: { tutor: ReturnType<typeof useTutor> }) {
  const on = new Set(tutor.pinned);
  const toggle = (id: string) => tutor.setPinned(on.has(id) ? tutor.pinned.filter((x) => x !== id) : [...tutor.pinned, id]);
  const count = tutor.choices.filter((c) => on.has(c.id)).length;
  if (tutor.choices.length === 0) return null;
  return (
    <Popover.Root>
      <Popover.Trigger
        title="Choose what the tutor reads in this conversation"
        className={cn("inline-flex h-10 items-center gap-1.5 rounded-full border px-3.5 text-small font-medium transition-colors", count > 0 ? "border-transparent bg-device-soft text-device" : "border-line text-ink-2 hover:bg-surface-2 hover:text-ink")}
      >
        <BookMarked aria-hidden="true" className="size-4" /> Sources{count > 0 ? ` (${count})` : ""}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content side="top" align="start" sideOffset={8} className="z-50 flex max-h-[320px] w-[320px] flex-col gap-1 overflow-auto rounded-card border border-line bg-surface p-2 text-small shadow-float">
          <p className="px-2 py-1 text-caption text-ink-2">{count > 0 ? "Reading only the pinned ones." : "Reading everything. Pin to narrow it."}</p>
          {tutor.choices.map((c) => (
            <button key={c.id} type="button" aria-pressed={on.has(c.id)} onClick={() => toggle(c.id)} className={cn("flex h-9 items-center gap-2 rounded-control px-2 text-left", on.has(c.id) ? "bg-device-soft text-device" : "hover:bg-surface-2")}>
              <Check aria-hidden="true" className={cn("size-4 shrink-0", on.has(c.id) ? "opacity-100" : "opacity-0")} />
              <span className="min-w-0 flex-1 truncate">{c.title}</span>
              <span className="text-caption text-ink-2">{c.kind === "unit" ? "Unit" : "Source"}</span>
            </button>
          ))}
          {count > 0 && (
            <button type="button" onClick={() => tutor.setPinned([])} className="mt-1 h-9 rounded-control px-2 text-left text-ink-2 hover:bg-surface-2">
              Read everything
            </button>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
