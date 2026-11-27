import type { DoneResult, Kernel, QueuedJob, RejectCode, Trace } from "@learning-os/kernel";
import { checkedHint, finishSolution, readPhoto, readResult, solve, writeHint, type Photo, type Solution } from "./flow";
import { MAX_HINTS } from "./prompts";

/**
 * One Snap & Solve session per photo or typed question, kept in memory so the screen can leave and come back (and so a
 * task that waited for a connection can land on the right session when it finishes). The session is the only place that
 * calls `flow`; the screen only reads it and presses its buttons.
 */

export type Stage = "reading" | "queued" | "read" | "no-question" | "empty" | "needs-connection" | "blocked" | "failed";

export interface HintRow {
  text: string;
  /** Null for the fixed fallback hint, which no model wrote. */
  trace: Trace | null;
}

export type SolutionState =
  | { status: "idle" }
  | { status: "working" }
  | { status: "queued"; jobId: string }
  | { status: "done"; solution: Solution }
  | { status: "blocked"; code: RejectCode }
  | { status: "failed" };

export interface Snap {
  id: string;
  source: "photo" | "typed";
  /** A preview of the photo for the page; never sent anywhere. */
  photoUrl?: string;
  photo?: Photo;
  stage: Stage;
  /** What the photo shows instead, when `stage` is "no-question" (may be empty). */
  seen?: string;
  /** Why the reading was refused, when `stage` is "blocked". */
  blocked?: RejectCode;
  /** The question: what was read from the photo, typed, or edited by the learner. */
  question: string;
  /** The Kernel's trace for the reading step (null for a typed question: nothing was read). */
  readTrace: Trace | null;
  /** The model's reading of the photo, as it was before the learner edited it. */
  edited: boolean;
  hints: HintRow[];
  hintStatus: "idle" | "writing" | "queued" | "failed" | "blocked";
  hintBlocked?: RejectCode;
  solution: SolutionState;
  /** The queued reading task, when `stage` is "queued". */
  readJob?: string;
  hintJob?: string;
  /**
   * Counts the learner's edits of the question. A step remembers the number it started under and drops its result if the number
   * has moved, so a slow hint, reading or solution never lands on a question it was not written for (even when the edit put
   * the same words back).
   */
  gen: number;
}

export interface SessionDeps {
  kernel(): Kernel | null;
  cancelQueued(jobId: string): Promise<void>;
  onJobDone(listener: (job: QueuedJob, result: DoneResult) => void): () => void;
  newId(): string;
  /** Said once when a worked solution that waited for a connection is ready. */
  notify?(message: string, detail?: string): void;
}

type Pending = { id: string; step: "read" | "hint" | "solve"; gen: number };

export function createSnapSession(deps: SessionDeps) {
  const snaps = new Map<string, Snap>();
  const pending = new Map<string, Pending>();
  const listeners = new Set<() => void>();
  const reads = new Map<string, Promise<void>>();
  let stop: (() => void) | null = null;

  const emit = () => listeners.forEach((listener) => listener());
  const get = (id: string) => snaps.get(id);
  function patch(id: string, change: Partial<Snap>) {
    const current = snaps.get(id);
    if (!current) return;
    snaps.set(id, { ...current, ...change });
    emit();
  }
  /** Listen for queued tasks finishing, once, for as long as the app runs. */
  function listen() {
    stop ??= deps.onJobDone((job, result) => void jobDone(job, result));
  }

  async function jobDone(job: QueuedJob, result: DoneResult) {
    const entry = pending.get(job.id);
    pending.delete(job.id);
    const kernel = deps.kernel();
    const snap = entry && get(entry.id);
    if (!entry || !snap || !kernel) return;
    // A result for a question the learner has since edited belongs to the old question and is dropped.
    const stale = () => get(entry.id)?.gen !== entry.gen;
    if (entry.step === "read") {
      if (stale()) return;
      const out = readResult(result);
      patch(
        entry.id,
        out.status === "read"
          ? { stage: "read", question: out.question, readTrace: out.trace, readJob: undefined }
          : out.status === "no-question"
            ? { stage: "no-question", seen: out.seen, readJob: undefined }
            : { stage: "empty", readJob: undefined },
      );
    } else if (entry.step === "hint") {
      const out = await checkedHint(kernel, { question: snap.question, earlier: snap.hints.map((h) => h.text), knownAnswer: knownAnswer(snap) }, result);
      if (stale()) return;
      if (out.status === "hint") patch(entry.id, { hints: [...(get(entry.id)?.hints ?? []), { text: out.text, trace: out.trace }], hintStatus: "idle", hintJob: undefined });
      else patch(entry.id, { hintStatus: "failed", hintJob: undefined });
    } else {
      const solution = await finishSolution(kernel, snap.question, result);
      if (stale()) return;
      patch(entry.id, { solution: { status: "done", solution } });
      deps.notify?.("Worked solution is ready", snap.question);
    }
  }

  const knownAnswer = (snap: Snap) => (snap.solution.status === "done" ? (snap.solution.solution.answer ?? undefined) : undefined);

  const blank = (id: string, over: Partial<Snap>): Snap => ({
    id,
    source: "typed",
    stage: "read",
    question: "",
    readTrace: null,
    edited: false,
    hints: [],
    hintStatus: "idle",
    solution: { status: "idle" },
    gen: 0,
    ...over,
  });

  async function startPhoto(photo: Photo, photoUrl?: string): Promise<string> {
    listen();
    const id = deps.newId();
    snaps.set(id, blank(id, { source: "photo", photo, photoUrl, stage: "reading" }));
    emit();
    // The page opens on "Reading…" at once; the reading finishes behind it (`idle` waits for it).
    reads.set(id, read(id).catch(() => patch(id, { stage: "failed" })).finally(() => void reads.delete(id)));
    return id;
  }

  async function read(id: string) {
    const snap = get(id);
    const kernel = deps.kernel();
    if (!snap?.photo) return;
    if (!kernel) return patch(id, { stage: "failed" });
    patch(id, { stage: "reading", readJob: undefined });
    const gen = snap.gen;
    const out = await readPhoto(kernel, snap.photo);
    // Gone, or the learner typed their own question while the photo was being read: the reading is not theirs any more.
    if (!get(id) || get(id)!.gen !== gen) return;
    switch (out.status) {
      case "read":
        return patch(id, { stage: "read", question: out.question, readTrace: out.trace });
      case "no-question":
        return patch(id, { stage: "no-question", seen: out.seen });
      case "empty":
        return patch(id, { stage: "empty" });
      case "queued":
        pending.set(out.jobId, { id, step: "read", gen });
        return patch(id, { stage: "queued", readJob: out.jobId });
      case "needs-connection":
        return patch(id, { stage: "needs-connection" });
      case "blocked":
        return patch(id, { stage: "blocked", blocked: out.code });
      case "failed":
        return patch(id, { stage: "failed" });
    }
  }

  function startTyped(text: string): string | null {
    const question = text.trim();
    if (!question) return null;
    listen();
    const id = deps.newId();
    snaps.set(id, blank(id, { question }));
    emit();
    return id;
  }

  /** "That's not right: edit the question": hints restart from 1, and a worked solution of the old question goes. */
  function editQuestion(id: string, text: string) {
    const question = text.trim();
    if (!question || !get(id)) return;
    for (const [job, entry] of pending) {
      if (entry.id === id) {
        pending.delete(job);
        void deps.cancelQueued(job);
      }
    }
    const current = get(id)!;
    // Typing the question over a photo that is still being read (or waiting to be) settles the reading: the learner's words stand.
    const readingDone = current.stage === "reading" || current.stage === "queued";
    patch(id, { question, edited: true, gen: current.gen + 1, hints: [], hintStatus: "idle", hintJob: undefined, hintBlocked: undefined, solution: { status: "idle" }, ...(readingDone ? { stage: "read" as const, readJob: undefined } : {}) });
  }

  async function showHint(id: string) {
    const snap = get(id);
    const kernel = deps.kernel();
    if (!snap || !kernel || snap.hintStatus === "writing" || snap.hintStatus === "queued" || snap.hints.length >= MAX_HINTS) return;
    patch(id, { hintStatus: "writing", hintBlocked: undefined });
    const gen = snap.gen;
    const out = await writeHint(kernel, { question: snap.question, earlier: snap.hints.map((h) => h.text), knownAnswer: knownAnswer(snap) });
    const now = get(id);
    // The question was edited while the hint was being written: that hint belongs to the old question.
    if (!now || now.gen !== gen) return;
    switch (out.status) {
      case "hint":
        return patch(id, { hints: [...now.hints, { text: out.text, trace: out.trace }], hintStatus: "idle" });
      case "queued":
        pending.set(out.jobId, { id, step: "hint", gen });
        return patch(id, { hintStatus: "queued", hintJob: out.jobId });
      case "blocked":
        return patch(id, { hintStatus: "blocked", hintBlocked: out.code });
      case "failed":
        return patch(id, { hintStatus: "failed" });
    }
  }

  async function showSolution(id: string) {
    const snap = get(id);
    const kernel = deps.kernel();
    if (!snap || !kernel || snap.solution.status === "working" || snap.solution.status === "queued") return;
    patch(id, { solution: { status: "working" } });
    const gen = snap.gen;
    const out = await solve(kernel, snap.question);
    const now = get(id);
    if (!now || now.gen !== gen) return;
    switch (out.status) {
      case "solution":
        return patch(id, { solution: { status: "done", solution: out.solution } });
      case "queued":
        pending.set(out.jobId, { id, step: "solve", gen });
        return patch(id, { solution: { status: "queued", jobId: out.jobId } });
      case "blocked":
        return patch(id, { solution: { status: "blocked", code: out.code } });
      case "failed":
        return patch(id, { solution: { status: "failed" } });
    }
  }

  /** "Cancel" on anything waiting for a connection: nothing is sent, and the step goes back to where it was. */
  async function cancel(id: string) {
    const snap = get(id);
    if (!snap) return;
    const jobs = [...pending].filter(([, entry]) => entry.id === id);
    for (const [job] of jobs) {
      pending.delete(job);
      await deps.cancelQueued(job);
    }
    patch(id, {
      ...(snap.stage === "queued" ? { stage: "failed" as const, readJob: undefined } : {}),
      ...(snap.hintStatus === "queued" ? { hintStatus: "idle" as const, hintJob: undefined } : {}),
      ...(snap.solution.status === "queued" ? { solution: { status: "idle" as const } } : {}),
    });
  }

  function discard(id: string) {
    for (const [job, entry] of pending) {
      if (entry.id === id) {
        pending.delete(job);
        void deps.cancelQueued(job);
      }
    }
    // The photo preview lives as long as the session does, so leaving the page and coming back still shows it.
    const url = snaps.get(id)?.photoUrl;
    if (url) URL.revokeObjectURL(url);
    snaps.delete(id);
    emit();
  }

  /** Forget every snap: queued work is cancelled, photo previews are released, nothing stays for the next person. */
  function clear() {
    for (const [job] of pending) void deps.cancelQueued(job);
    pending.clear();
    for (const snap of snaps.values()) if (snap.photoUrl) URL.revokeObjectURL(snap.photoUrl);
    snaps.clear();
    reads.clear();
    emit();
  }

  return {
    get,
    clear,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    startPhoto,
    startTyped,
    retryRead: read,
    /** Resolves when the reading of this photo has finished (or was dropped). */
    idle: (id: string) => reads.get(id) ?? Promise.resolve(),
    editQuestion,
    showHint,
    showSolution,
    cancel,
    discard,
  };
}

export type SnapSession = ReturnType<typeof createSnapSession>;
