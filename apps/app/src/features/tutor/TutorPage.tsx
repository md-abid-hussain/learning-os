import type { Trace, TutorMode } from "@learning-os/kernel";
import type { Proposal } from "@learning-os/schema";
import { useLiveQuery } from "dexie-react-hooks";
import { ArrowUp, Check, ChevronDown, Globe, LoaderCircle, Square } from "lucide-react";
import { DropdownMenu, Popover } from "radix-ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { LiveAnswer, ProposalCard, RefChips, StepTrace } from "@/agent";
import { setProposalOutcome } from "@/agent/history";
import { approveProposal } from "@/agent/proposals";
import { CopyButton, linkRefs } from "@/agent/ui/Answer";
import { UserMessage } from "@/agent/ui/Conversation";
import { OffMaterialTag, RouteTag, Segmented, SmallButton } from "@/agent/ui/parts";
import { liveText, splitGeneral } from "@/agent/general";
import { StreamText } from "@/components/fx";
import { Markdown } from "@/components/content/Markdown";
import { StoredSearchSuggestions } from "@/components/SearchSuggestions";
import { CloudUnreachable } from "@/components/ui/cloud-unreachable";
import { OfflineNotice } from "@/components/ui/offline-notice";
import { db } from "@/data/db";
import { dedupeCitations, stripCitationMarks } from "@/features/library/lib/ask";
import { MicButton } from "@/features/voice/MicButton";
import { cloudDidNotAnswer } from "@/kernel/fallbackNote";
import { useAnnounceStream } from "@/kernel/live";
import { canRunOtherWay, useRuntime } from "@/kernel/runtime";
import { detectLanguage, langAttrs } from "@/lib/language";
import { useMotion } from "@/lib/motion";
import { useTitle } from "@/lib/useTitle";
import { canRunOther, otherRunText, runOtherLabel } from "./lib/otherRun";
import { cn } from "@/lib/utils";
import { VisualBlocks } from "@/visuals/VisualBlocks";
import { showOfflineNotice } from "./lib/notice";
import { MODE_INFO, VISUAL_KINDS, type VisualKind } from "./lib/turn";
import { useTutor, type StoredMessage } from "./lib/useTutor";

const MODES = (Object.keys(MODE_INFO) as TutorMode[]).map((m) => ({ value: m, label: MODE_INFO[m].label }));
/** The one action shown on every answer; everything else is in the "Make" menu. */
const PRIMARY: VisualKind = "diagram";
const MENU_ACTIONS: VisualKind[] = ["cards", "quiz", "table", "steps"];
/** The advanced visuals, in the same menu below a divider. */
const MORE_ACTIONS: VisualKind[] = ["plot", "geometry", "code", "mermaid", "sim"];
const menuItem = "flex h-8 cursor-pointer select-none items-center rounded-[6px] px-2.5 text-small outline-none data-[disabled]:opacity-50 data-[highlighted]:bg-surface-2";
const popover = "z-50 rounded-[12px] border border-line bg-surface shadow-[0_12px_32px_rgb(16_17_20/0.12),0_1px_3px_rgb(16_17_20/0.08)] data-[state=open]:animate-in data-[state=open]:fade-in-0";

type Tutor = ReturnType<typeof useTutor>;

/** The Tutor (design §5): the mode control, what it reads, New chat; a 720 px thread; the composer at the bottom. */
export function Component() {
  const { courseId = null } = useParams();
  const course = useLiveQuery(async () => (courseId ? ((await db.courses.get(courseId)) ?? null) : null), [courseId]);
  const tutor = useTutor(courseId);
  const { device } = useRuntime();
  useTitle("Tutor", course?.title);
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

  const starters = useMemo(() => [...tutor.titles.values()].slice(0, 3).map((t) => `Explain ${t.toLowerCase()} to me`), [tutor.titles]);

  const submit = () => {
    const text = draft.trim();
    if (!text || busy) return;
    setDraft("");
    void tutor.send(text);
  };

  return (
    // Full bleed inside the panel: the toolbar runs under the top bar and the composer sits at the bottom (design §5 Tutor).
    <div className="-mx-4 -mb-[calc(76px+2rem)] -mt-6 flex min-h-[calc(100dvh-52px)] flex-col sm:-mx-8 sm:-mb-12 sm:-mt-8 min-[1100px]:min-h-[calc(100dvh-68px)]">
      <div className={cn("sticky -top-6 z-10 flex flex-wrap items-center gap-x-2.5 gap-y-2 border-b border-line bg-surface px-4 py-2.5 sm:-top-8 sm:px-6", !tutor.modeReady && "invisible")}>
        <Segmented label="How the tutor helps" value={tutor.mode} options={MODES} onChange={(m) => tutor.setMode(m)} />
        <ScopeMenu tutor={tutor} courseTitle={course?.title} />
        {tutor.messages.length > 0 && (
          // Starting over deletes this conversation, so it asks twice.
          <button
            type="button"
            onClick={() => (armed ? (setArmed(false), void tutor.clear()) : setArmed(true))}
            onBlur={() => setArmed(false)}
            className={cn("ml-auto inline-flex h-8 items-center whitespace-nowrap rounded-[8px] px-2.5 text-small text-ink-2 hover:bg-surface-2 hover:text-ink", armed && "text-danger hover:text-danger")}
          >
            {armed ? "Clear this chat?" : "New chat"}
          </button>
        )}
      </div>

      <div className="flex-1 px-4 pb-2 pt-6 sm:px-6">
        <section aria-label="Conversation" className="mx-auto flex w-full max-w-[720px] flex-col gap-[18px]">
          {tutor.loaded && tutor.messages.length === 0 && !tutor.pending && (
            <div className="flex flex-col gap-3">
              <p className="text-body text-ink-2">{tutor.titles.size === 0 ? "Nothing added yet, so the tutor answers from the web and what it knows." : MODE_INFO[tutor.mode].hint + "."}</p>
              {starters.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {starters.map((s) => (
                    <button key={s} type="button" onClick={() => void tutor.send(s)} className="h-8 rounded-[8px] border border-line bg-surface px-3 text-small hover:bg-surface-2">
                      {s}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {tutor.messages.map((m) => (m.role === "user" ? <UserMessage key={m.id} text={m.text} /> : <TutorMessage key={m.id} message={m} titles={tutor.titles} tutor={tutor} />))}

          {tutor.recorded && !busy && (
            <div className="flex flex-col gap-1 text-caption text-ink-2" aria-live="polite">
              {tutor.recorded.items.map((i, n) => (
                <p key={i.eventId} className="flex flex-wrap items-center gap-x-2">
                  <span>
                    {i.undone ? "Undone" : "Saved to your progress"}: {i.title}, {i.undone ? "not counted" : i.correct ? "right" : "missed, now a card"}
                  </span>
                  {!i.undone && (
                    <button type="button" onClick={() => void tutor.undo(n)} className="rounded-[4px] text-ink underline underline-offset-2">
                      Undo
                    </button>
                  )}
                </p>
              ))}
            </div>
          )}

          {tutor.pending?.phase === "searching" && <Working text="Looking through the course" />}
          {tutor.pending?.phase === "answering" && tutor.pending.steps && <LiveAnswer steps={tutor.pending.steps} text={tutor.pending.text} />}
          {tutor.pending?.phase === "answering" && !tutor.pending.steps && (
            <div className="flex flex-col gap-2">
              <Working text={tutor.pending.fellBack ? cloudDidNotAnswer("Thinking") : tutor.pending.target === "device" ? "Thinking on this device" : "Asking the cloud"} />
              {tutor.pending.text && (
                <div className="whitespace-pre-wrap text-body leading-6">
                  <StreamText text={liveText(tutor.pending.text)} />
                </div>
              )}
            </div>
          )}
          {tutor.pending?.phase === "failed" && (tutor.pending.cloud ? <CloudUnreachable works="Your library and the on-device tutor still work. Ask again when you like." /> : <p className="rounded-[10px] border border-line px-3 py-2 text-small text-danger">{tutor.pending.reason}</p>)}
          <div ref={end} className="scroll-mb-24" />
        </section>
      </div>

      <div className="sticky -bottom-[calc(76px+2rem)] bg-surface px-4 pb-3.5 pt-2.5 sm:-bottom-12 sm:px-6">
        <div className="mx-auto flex w-full max-w-[720px] flex-col gap-2">
          {showOfflineNotice(device, tutor.pending?.phase) && <OfflineNotice doing="Answering from the cloud" then="Ask again when you are back online." />}
          <form
            className="flex items-center gap-1.5 rounded-[12px] border border-line bg-surface py-1.5 pl-3.5 pr-1.5 shadow-[0_1px_2px_rgb(16_17_20/0.06)] focus-within:border-ink-2 dark:shadow-none"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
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
              rows={1}
              maxLength={4000}
              placeholder={tutor.mode === "check" ? "Paste or type your working" : tutor.mode === "quiz" ? "Say what to be quizzed on, or just say go" : tutor.messages.length > 0 ? "Ask a follow-up" : "Ask the tutor"}
              className="field-sizing-content max-h-40 min-h-8 min-w-0 flex-1 resize-none bg-transparent py-1.5 text-body outline-none placeholder:text-ink-2"
            />
            <MicButton label="Speak to the tutor" language={course?.course?.language} className="size-8 shrink-0 self-end rounded-[8px] border border-line" field={{ value: draft, set: setDraft }} />
            {busy ? (
              <button type="button" onClick={tutor.stop} aria-label="Stop" className="grid size-8 shrink-0 place-items-center self-end rounded-[8px] border border-line bg-surface hover:bg-surface-2">
                <Square aria-hidden="true" className="size-3.5" />
              </button>
            ) : (
              <button type="submit" disabled={!draft.trim()} aria-label="Send" className="grid size-8 shrink-0 place-items-center self-end rounded-[8px] bg-ink text-surface disabled:opacity-40">
                <ArrowUp aria-hidden="true" className="size-4" />
              </button>
            )}
          </form>
        </div>
      </div>
    </div>
  );
}

function Working({ text }: { text: string }) {
  return (
    <p className="flex items-center gap-2 text-small text-ink-2">
      <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin" /> {text}
    </p>
  );
}

/** What the tutor reads: the course (or everything), the pinned sources, and whether it may search the web. */
function ScopeMenu({ tutor, courseTitle }: { tutor: Tutor; courseTitle?: string }) {
  const on = new Set(tutor.pinned);
  const pinned = tutor.choices.filter((c) => on.has(c.id)).length;
  const base = pinned > 0 ? `${pinned} pinned ${pinned === 1 ? "source" : "sources"}` : (courseTitle ?? "Everything");
  const toggle = (id: string) => tutor.setPinned(on.has(id) ? tutor.pinned.filter((x) => x !== id) : [...tutor.pinned, id]);
  return (
    <Popover.Root>
      <Popover.Trigger className="inline-flex h-8 max-w-full min-w-0 items-center gap-1.5 rounded-[8px] border border-line bg-surface px-2.5 text-small font-medium hover:bg-surface-2">
        <span className="truncate">
          {base}
          {tutor.web ? " and the web" : ""}
        </span>
        <ChevronDown aria-hidden="true" className="size-3.5 shrink-0 text-ink-2" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="start" sideOffset={6} className={cn(popover, "flex max-h-[360px] w-[320px] flex-col overflow-hidden")}>
          <button type="button" role="switch" aria-checked={tutor.web} onClick={() => tutor.toggleWeb(!tutor.web)} className="flex items-center gap-3 border-b border-line px-3 py-2.5 text-left hover:bg-surface-2">
            <Globe aria-hidden="true" className="size-4 shrink-0 text-ink-2" />
            <span className="min-w-0 flex-1">
              <span className="block text-small font-medium">Search the web</span>
              <span className="block text-caption text-ink-2">{tutor.web ? "When the course does not cover it" : "Off: the course and what it knows"}</span>
            </span>
            <span aria-hidden="true" className={cn("relative h-5 w-9 shrink-0 rounded-full transition-colors", tutor.web ? "bg-ink" : "bg-line")}>
              <span className={cn("absolute top-0.5 size-4 rounded-full bg-surface transition-[left]", tutor.web ? "left-[18px]" : "left-0.5")} />
            </span>
          </button>
          {tutor.choices.length > 0 && (
            <div className="flex min-h-0 flex-col overflow-y-auto p-1.5">
              <p className="px-1.5 py-1 text-caption text-ink-2">{pinned > 0 ? "Reading only the pinned ones" : "Reading everything. Pin to narrow it."}</p>
              {tutor.choices.map((c) => (
                <button key={c.id} type="button" aria-pressed={on.has(c.id)} onClick={() => toggle(c.id)} className="flex h-8 items-center gap-2 rounded-[6px] px-1.5 text-left text-small hover:bg-surface-2">
                  <Check aria-hidden="true" className={cn("size-4 shrink-0", on.has(c.id) ? "opacity-100" : "opacity-0")} />
                  <span className="min-w-0 flex-1 truncate">{c.title}</span>
                  <span className="text-caption text-ink-2">{c.kind === "unit" ? "Unit" : "Source"}</span>
                </button>
              ))}
              {pinned > 0 && (
                <button type="button" onClick={() => tutor.setPinned([])} className="mt-1 h-8 rounded-[6px] px-1.5 text-left text-small text-ink-2 hover:bg-surface-2">
                  Read everything
                </button>
              )}
            </div>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function TutorMessage({ message, titles, tutor }: { message: StoredMessage; titles: Map<string, string>; tutor: Tutor }) {
  // An answer from the study agent: its steps and citations replace the passage count (S4).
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
  const answered = message.trace?.target === "device" ? "device" : "cloud";
  const asked = answered === "device" ? "cloud" : "device";
  const { device, online } = useRuntime();
  // Where the second answer ran, from its own trace (MD-511): the Kernel falls back to the cloud when the device has no model.
  const otherText = otherRunText(asked, other?.trace?.target);
  // Offered only when it can run there now: the device model ready and the prompt within what it holds, or the cloud in reach;
  // and only for an answer from this visit (the Kernel remembers the task to re-run).
  const offerOther = Boolean(message.taskId) && canRunOther(answered, device, online) && canRunOtherWay({ taskId: message.taskId!, target: answered });
  // The second answer streams in, so it is not a live region; its start and end are spoken once.
  useAnnounceStream(other?.running === true, `${runOtherLabel(answered).replace(/^Run/, "Running it")}.`, "The second answer is ready.");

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
  const web = message.citations.some((c) => c.webUrl) || (agent && (message.refs ?? []).some((r) => r.url));

  return (
    <article {...langAttrs(detectLanguage(message.text))} className="flex flex-col gap-3">
      {agent && <StepTrace steps={message.steps} />}
      {message.text && (
        <div className="min-w-0">
          <Markdown>{agent ? linkRefs(message.text, message.refs ?? [], `sources-${message.id}`) : stripCitationMarks(message.text)}</Markdown>
        </div>
      )}
      {agent &&
        (message.proposals ?? []).map((p) => (
          <ProposalCard key={p.id} proposal={p} onDecide={(choice, edited) => decide(p, choice, edited)} />
        ))}
      {message.blocks.length > 0 && <VisualBlocks input={{ v: 1, blocks: message.blocks }} />}
      {agent && <RefChips refs={message.refs ?? []} messageId={message.id} />}
      {!agent && citations.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Sources">
          {citations.map((c, i) =>
            c.webUrl ? (
              <li key={c.passageId}>
                <a href={c.webUrl} target="_blank" rel="noreferrer noopener" className="inline-flex h-7 max-w-full items-center gap-[7px] rounded-[7px] border border-line pl-1.5 pr-2.5 text-caption hover:bg-surface-2">
                  <span className="grid size-4 shrink-0 place-items-center rounded-[4px] bg-surface-2 text-[10px] font-semibold text-ink-2">{i + 1}</span>
                  <span className="truncate">{c.quote.slice(0, 48)}</span>
                </a>
              </li>
            ) : (
              <li key={c.passageId}>
                <Popover.Root>
                  <Popover.Trigger className="inline-flex h-7 max-w-full items-center gap-[7px] rounded-[7px] border border-line pl-1.5 pr-2.5 text-caption hover:bg-surface-2">
                    <span className="grid size-4 shrink-0 place-items-center rounded-[4px] bg-surface-2 text-[10px] font-semibold text-ink-2">{i + 1}</span>
                    <span className="text-ink-2">Your file</span>
                    <span className="truncate">{titles.get(c.sourceId) ?? "Course"}</span>
                  </Popover.Trigger>
                  <Popover.Portal>
                    <Popover.Content sideOffset={6} className={cn(popover, "max-w-[420px] p-4 text-small")}>
                      <div className="mb-1 font-medium">{titles.get(c.sourceId) ?? "Course"}</div>
                      <p className="whitespace-pre-wrap text-ink-2">{c.quote}</p>
                    </Popover.Content>
                  </Popover.Portal>
                </Popover.Root>
              </li>
            ),
          )}
        </ul>
      )}
      {web && <StoredSearchSuggestions id={message.id} />}
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2">
        {message.trace && <RouteTag target={message.trace.target} ms={message.trace.latencyMs} />}
        {message.offMaterial && <OffMaterialTag />}
        {!agent && message.trace?.passageCount ? <span className="text-caption text-ink-2">from {message.trace.passageCount} passages</span> : null}
        {message.text && <CopyButton text={message.text} />}
        <SmallButton disabled={making !== null} onClick={() => void draw(PRIMARY)}>
          {making === PRIMARY ? "Drawing" : VISUAL_KINDS[PRIMARY].label}
        </SmallButton>
        <SmallButton disabled={tutor.pending?.phase === "answering"} onClick={() => void tutor.send("Quiz me on what you just explained.", "quiz")}>
          Quiz me on this
        </SmallButton>
        <DropdownMenu.Root modal={false}>
          <DropdownMenu.Trigger asChild>
            <SmallButton disabled={making !== null} aria-label="Make something else from this answer">
              {making !== null && making !== PRIMARY ? "Making" : "Make"}
            </SmallButton>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content align="start" sideOffset={6} className={cn(popover, "w-52 p-1")}>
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
        {!agent && message.trace && (offerOther || other) && (
          <SmallButton disabled={other?.running || !offerOther} onClick={() => void rerun()}>
            {other?.running ? "Running" : runOtherLabel(answered)}
          </SmallButton>
        )}
      </div>
      {failed && <p className="text-small text-ink-2">That could not be drawn. Try again, or another kind.</p>}
      {other && (other.text || other.running || other.failed) && (
        <div className="flex flex-col gap-2 rounded-[10px] border border-line p-4">
          <div className="text-small font-medium text-ink-2">{otherText.heading}</div>
          {otherText.note && <p className="text-small text-ink-2">{otherText.note}</p>}
          {other.running && !other.text && <Working text="Running" />}
          {other.text && <Markdown>{stripCitationMarks(other.running ? liveText(other.text) : splitGeneral(other.text).text)}</Markdown>}
          {other.trace && (
            <div className="flex flex-wrap items-center gap-2">
              <RouteTag target={other.trace.target} ms={other.trace.latencyMs} />
              {!other.running && splitGeneral(other.text).general && <OffMaterialTag />}
            </div>
          )}
          {other.failed && <p className="text-small text-danger">That did not run. {asked === "cloud" ? "Check the connection." : "The device model may not be ready."}</p>}
        </div>
      )}
    </article>
  );
}
