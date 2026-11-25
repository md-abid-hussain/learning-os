import type { ModelClass } from "@learning-os/kernel";
import { STEP_ORDER, type BuildReport, type BuildState, type Flag, type StepId, type Usage } from "./types";

/**
 * Flags about sections, diagrams and answer checks are worked out from the records, not stored. That way
 * retrying a section cannot leave a stale flag behind. Flags from the outline and assemble steps are stored.
 */
export function collectFlags(state: BuildState): Flag[] {
  const titles = new Map(state.outline.map((c) => [c.id, c.title]));
  const name = (id: string) => titles.get(id) ?? id;
  const derived: Flag[] = [];

  for (const section of Object.values(state.sections)) {
    if (section.status === "failed") {
      derived.push({
        code: "section-failed",
        severity: "error",
        step: "sections",
        targetId: section.conceptId,
        message: `"${name(section.conceptId)}" did not build and is not in the pack.`,
        detail: { attempts: section.attempts, ...(section.error ? { error: section.error } : {}) },
      });
    }
  }
  for (const section of Object.values(state.sections)) {
    if (section.status === "done" && section.builtOn === "fast") {
      derived.push({
        code: "built-on-fast-model",
        severity: "info",
        step: "sections",
        targetId: section.conceptId,
        message: `"${name(section.conceptId)}" was built on the fast model because the main one was busy. Read it through before publishing.`,
      });
    }
  }
  for (const diagram of Object.values(state.diagrams)) {
    if (diagram.status === "rejected" || diagram.status === "failed") {
      derived.push({
        code: diagram.status === "rejected" ? "diagram-rejected" : "diagram-failed",
        severity: diagram.status === "rejected" ? "warning" : "info",
        step: "diagrams",
        targetId: diagram.conceptId,
        message:
          diagram.status === "rejected"
            ? `The diagram for "${name(diagram.conceptId)}" was left out because it failed the safety check.`
            : `No diagram was made for "${name(diagram.conceptId)}".`,
        ...(diagram.reason ? { detail: { reason: diagram.reason } } : {}),
      });
    }
  }
  for (const check of Object.values(state.verification)) {
    if (check.status === "mismatch") {
      derived.push({
        code: "answer-key-mismatch",
        severity: "error",
        step: "verify",
        targetId: check.key,
        message: `A numeric answer in "${name(check.conceptId)}" does not match the computed value. Check it before publishing; it has not been changed.`,
        detail: { expected: check.expected, computed: check.computed },
      });
    } else if (check.status === "unverified") {
      derived.push({
        code: "answer-key-unverified",
        severity: "info",
        step: "verify",
        targetId: check.key,
        message: `A numeric answer in "${name(check.conceptId)}" could not be checked.`,
        ...(check.reason ? { detail: { reason: check.reason } } : {}),
      });
    }
  }
  const checks = Object.values(state.verification);
  if (state.steps.verify.status === "done" && checks.length > 0 && !checks.some((c) => c.status === "confirmed")) {
    derived.push({ code: "answer-key-unverified", severity: "warning", step: "verify", message: "None of the numeric answers could be checked, so the answer keys are as the model wrote them. Check them before publishing." });
  }
  return [...state.flags, ...derived];
}

function add(into: Usage, from: Usage) {
  into.calls += from.calls;
  into.inTokens += from.inTokens;
  into.outTokens += from.outTokens;
  into.estimatedCalls = (into.estimatedCalls ?? 0) + (from.estimatedCalls ?? 0);
}

/** The build report: status per step and section, flags with reasons, models, tokens and time. */
export function buildReport(state: BuildState, modelNames: Partial<Record<ModelClass, string>> = {}): BuildReport {
  const total: Usage = { calls: 0, inTokens: 0, outTokens: 0, estimatedCalls: 0 };
  for (const usage of Object.values(state.usageByModel)) add(total, usage);

  const questionCounts = new Map<string, number>();
  for (const q of state.pack?.questions ?? []) for (const id of q.conceptIds) questionCounts.set(id, (questionCounts.get(id) ?? 0) + 1);

  return {
    buildId: state.buildId,
    title: state.options.title,
    status: state.status,
    ...(state.pauseReason ? { pauseReason: state.pauseReason } : {}),
    tier: state.options.tier,
    models: (Object.entries(state.usageByModel) as [ModelClass, Usage][]).map(([modelClass, usage]) => ({
      modelClass,
      ...(modelNames[modelClass] ? { name: modelNames[modelClass] } : {}),
      ...usage,
    })),
    steps: STEP_ORDER.map((id: StepId) => {
      const step = state.steps[id];
      return {
        id,
        status: step.status,
        ...(step.startedAt !== undefined && step.endedAt !== undefined ? { durationMs: step.endedAt - step.startedAt } : {}),
        ...(step.detail ? { detail: step.detail } : {}),
        ...(step.error ? { error: step.error } : {}),
      };
    }),
    sections: state.outline.map((concept) => {
      const section = state.sections[concept.id];
      return {
        conceptId: concept.id,
        title: concept.title,
        status: section?.status ?? "pending",
        attempts: section?.attempts ?? 0,
        questions: questionCounts.get(concept.id) ?? section?.data?.questions.length ?? 0,
        ...(section?.error ? { error: section.error } : {}),
        ...(section?.builtOn ? { builtOn: section.builtOn } : {}),
      };
    }),
    flags: collectFlags(state),
    tokens: { inTokens: total.inTokens, outTokens: total.outTokens, calls: total.calls, estimatedCalls: total.estimatedCalls ?? 0 },
    elapsedMs: state.elapsedMs,
    counts: {
      concepts: state.pack?.concepts.length ?? Object.values(state.sections).filter((s) => s.status === "done").length,
      questions: state.pack?.questions.length ?? 0,
      workedExamples: state.pack?.workedExamples.length ?? 0,
      diagrams: state.pack?.diagrams.length ?? 0,
    },
    ...(state.checksum ? { checksum: state.checksum } : {}),
  };
}
