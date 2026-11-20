import { Link, Navigate, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { Plus, Trash2, TriangleAlert, X } from "lucide-react";
import { MAX_HINTS, type Pack, type Question } from "@learning-os/schema";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useTitle } from "@/lib/useTitle";
import { answerKeyCheckId, questionForKey } from "@/builder/checks";
import { EditableText } from "@/builder/EditableText";
import { itemPath, reviewPath } from "@/builder/paths";
import { useDraft } from "@/builder/useDraft";
import { leaksAnswer } from "@/study/hintLeak";
import { useWorkspace } from "@/shell/WorkspaceContext";

const TYPE_LABEL: Record<Question["type"], string> = { mcq: "Multiple choice", short: "Short answer", numeric: "Numeric", long: "Long answer" };
const MAX_OPTIONS = 6;
const letter = (i: number) => String.fromCharCode(65 + i);

/** Question editor (S2.4): stem, options and the correct answer, the written-answer rubric, and the hint ladder, with the answer-key and hint checks. */
export function QuestionEditor() {
  const { itemId = "" } = useParams();
  const draft = useDraft();
  const { workspace } = useWorkspace();
  const navigate = useNavigate();
  const { pack } = draft;
  const question = pack.questions.find((q) => q.id === itemId);
  const concept = pack.concepts.find((c) => c.id === question?.conceptIds[0]);
  useTitle(question ? "Question · Review" : "Review");
  if (!question || !concept) return <Navigate replace to={reviewPath(workspace.id, pack.id)} />;

  const index = pack.questions.filter((q) => q.conceptIds[0] === concept.id).indexOf(question);
  const keyFlag = draft.flags.find((f) => f.code === "answer-key-mismatch" && f.targetId && questionForKey(pack, f.targetId)?.id === question.id);
  const keyOpen = Boolean(keyFlag) && draft.checks.some((c) => c.id === answerKeyCheckId(question.id));
  const computed = typeof keyFlag?.detail?.computed === "string" ? keyFlag.detail.computed : undefined;
  const ro = draft.readOnly;

  const qid = question.id;
  const patch = (change: Partial<Question>, answerChanged = false) => {
    const result = draft.edit((p) => ({ ...p, questions: p.questions.map((q) => (q.id === qid ? ({ ...q, ...change } as Question) : q)) }), concept.id);
    if (result.ok && answerChanged) draft.resolve(answerKeyCheckId(qid));
    return result;
  };
  const options = question.options ?? [];
  const correct = options.indexOf(question.answer);

  /** Replace the options, keeping the correct one by position so renaming it renames the answer too. */
  const setOptions = (next: string[], correctAt: number, answerChanged = true) => patch({ options: next, answer: next[correctAt] ?? next[0]! }, answerChanged);

  function remove() {
    const at = pack.questions.findIndex((q) => q.id === qid);
    const removed = pack.questions[at]!;
    const result = draft.edit((p) => ({ ...p, questions: p.questions.filter((q) => q.id !== removed.id) }), concept!.id);
    if (!result.ok) return toast(result.message);
    navigate(itemPath(workspace.id, pack.id, { type: "concept", id: concept!.id }));
    toast(`Question ${index + 1} deleted`, {
      action: { label: "Undo", onClick: () => draft.edit((p) => ({ ...p, questions: insertAt(p, removed, at) }), concept!.id) },
      duration: 10_000,
    });
  }

  return (
    <div className="space-y-5" key={question.id}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-caption uppercase tracking-wide text-muted-foreground">
            {ro ? "Published" : "Draft"} · version {draft.version}
          </p>
          <h1 tabIndex={-1} className="font-display text-title-l font-semibold outline-none">
            {concept.title} · Question {index + 1}
          </h1>
        </div>
        <Button variant="ghost" size="sm" onClick={remove} disabled={ro} className="pointer-coarse:h-11">
          <Trash2 aria-hidden />
          Delete
        </Button>
      </div>

      {keyOpen && (
        <Alert variant="warning" role="status">
          <TriangleAlert aria-hidden />
          <AlertTitle>The answer key didn't match the maths</AlertTitle>
          <AlertDescription className="space-y-2 text-foreground">
            <p>{computed ? `Running the calculation gives ${computed}, but the key says ${question.answer}. Fix the key or the question.` : "Running the calculation gave a different answer from the key. Fix the key or the question."}</p>
            <div className="flex flex-wrap gap-2">
              {computed && question.type !== "mcq" && (
                <Button size="sm" disabled={ro} onClick={() => patch({ answer: computed }, true)} className="pointer-coarse:h-11">
                  Use {computed}
                </Button>
              )}
              {computed && question.type === "mcq" && options.includes(computed) && (
                <Button size="sm" disabled={ro} onClick={() => patch({ answer: computed }, true)} className="pointer-coarse:h-11">
                  Use {computed}
                </Button>
              )}
              <Button size="sm" variant="outline" disabled={ro} onClick={() => draft.resolve(answerKeyCheckId(question.id))} className="pointer-coarse:h-11">
                Keep my answer
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      )}

      <dl className="grid gap-3 @min-[560px]/review:grid-cols-2">
        <div>
          <dt className="text-body font-medium">Type</dt>
          <dd className="text-body text-muted-foreground">{TYPE_LABEL[question.type]}</dd>
        </div>
        <div>
          <dt className="text-body font-medium">Concept</dt>
          <dd>
            <Link to={itemPath(workspace.id, pack.id, { type: "concept", id: concept.id })} className="underline">
              {concept.title}
            </Link>
          </dd>
        </div>
      </dl>

      <EditableText label="Question" value={question.stem} multiline rows={4} disabled={ro} onCommit={(stem) => patch({ stem })} />

      {question.type === "mcq" ? (
        <fieldset className="space-y-2">
          <legend className="text-body font-medium">Options (choose the correct one)</legend>
          <ul className="space-y-2">
            {options.map((option, i) => (
              <li key={i} className="flex items-start gap-2">
                <input type="radio" name="correct" checked={correct === i} disabled={ro} onChange={() => patch({ answer: option }, true)} aria-label={`Correct answer ${letter(i)}`} className="mt-3 size-4" />
                <div className="min-w-0 flex-1">
                  <EditableText label={`Option ${letter(i)}`} value={option} disabled={ro} onCommit={(text) => setOptions(options.map((o, k) => (k === i ? text : o)), correct)} />
                </div>
                <Button variant="ghost" size="icon" aria-label={`Remove option ${letter(i)}`} disabled={ro || options.length <= 2} onClick={() => setOptions(options.filter((_, k) => k !== i), correct === i ? 0 : correct > i ? correct - 1 : correct)} className="mt-6 pointer-coarse:size-11">
                  <X aria-hidden />
                </Button>
              </li>
            ))}
          </ul>
          {options.length < MAX_OPTIONS && (
            <Button variant="ghost" size="sm" disabled={ro} onClick={() => setOptions([...options, `Option ${letter(options.length)}`], correct, false)} className="pointer-coarse:h-11">
              <Plus aria-hidden />
              Add option
            </Button>
          )}
          {correct < 0 && <p role="alert" className="text-caption text-destructive">Choose the correct answer.</p>}
        </fieldset>
      ) : (
        <EditableText label={question.type === "numeric" ? "Answer (a number)" : "Answer"} value={question.answer} multiline={question.type !== "numeric"} disabled={ro} onCommit={(answer) => patch({ answer }, true)} />
      )}

      {question.rubric && (
        <fieldset className="space-y-3">
          <legend className="text-body font-medium">Marking criteria</legend>
          {question.rubric.criteria.map((criterion) => (
            <div key={criterion.id} className="grid grid-cols-[1fr_5rem] items-start gap-2">
              <EditableText
                label="Criterion"
                value={criterion.description}
                disabled={ro}
                onCommit={(description) => patch({ rubric: { criteria: question.rubric!.criteria.map((c) => (c.id === criterion.id ? { ...c, description } : c)) } })}
              />
              <div className="space-y-1">
                <label htmlFor={`marks-${criterion.id}`} className="text-body font-medium">
                  Marks
                </label>
                <Input
                  id={`marks-${criterion.id}`}
                  type="number"
                  min={0.5}
                  step={0.5}
                  defaultValue={criterion.marks}
                  disabled={ro}
                  onChange={(e) => {
                    const marks = Number(e.target.value);
                    if (marks > 0) patch({ rubric: { criteria: question.rubric!.criteria.map((c) => (c.id === criterion.id ? { ...c, marks } : c)) } });
                  }}
                />
              </div>
            </div>
          ))}
        </fieldset>
      )}

      <fieldset className="space-y-2">
        <legend className="text-body font-medium">Hint ladder</legend>
        <p className="text-caption text-muted-foreground">Hints must stop before the final answer</p>
        {question.hintLadder.map((hint, i) => {
          const leaks = leaksAnswer(hint, question);
          return (
            <div key={i} className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <EditableText
                  label={`Hint ${i + 1}`}
                  value={hint}
                  multiline
                  rows={2}
                  disabled={ro}
                  describedBy={leaks ? `hint-warn-${i}` : undefined}
                  onCommit={(text) => patch({ hintLadder: question.hintLadder.map((h, k) => (k === i ? text : h)) })}
                />
                {leaks && (
                  <p id={`hint-warn-${i}`} role="status" className="mt-1 flex items-center gap-1 text-caption text-warning">
                    <TriangleAlert aria-hidden className="size-3.5" />
                    Hint {i + 1} is very close to the answer. Hints should leave the last step to the learner.
                  </p>
                )}
              </div>
              <Button variant="ghost" size="icon" aria-label={`Remove hint ${i + 1}`} disabled={ro} onClick={() => patch({ hintLadder: question.hintLadder.filter((_, k) => k !== i) })} className="mt-6 pointer-coarse:size-11">
                <X aria-hidden />
              </Button>
            </div>
          );
        })}
        {question.hintLadder.length < MAX_HINTS && (
          <Button variant="ghost" size="sm" disabled={ro} onClick={() => patch({ hintLadder: [...question.hintLadder, "Think about the first step."] })} className="pointer-coarse:h-11">
            <Plus aria-hidden />
            Add hint
          </Button>
        )}
      </fieldset>
    </div>
  );
}

function insertAt(pack: Pack, question: Question, at: number): Question[] {
  const next = [...pack.questions];
  next.splice(Math.min(at, next.length), 0, question);
  return next;
}
