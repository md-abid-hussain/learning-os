/**
 * The named steps of a unit build (design system 5.4), read from the label the build job reports (`build.ts`). The labels are the
 * app's own, so this is a lookup, not a guess: brief, outline, sections ("3 of 7 sections"), diagrams, saving.
 */
export type StepState = "done" | "current" | "todo";
export interface BuildStep {
  id: "brief" | "outline" | "sections" | "diagrams" | "saving";
  label: string;
  state: StepState;
  detail?: string;
}

const ORDER: { id: BuildStep["id"]; label: string }[] = [
  { id: "brief", label: "Study brief" },
  { id: "outline", label: "Outline" },
  { id: "sections", label: "Sections" },
  { id: "diagrams", label: "Diagrams" },
  { id: "saving", label: "Saving" },
];

/** Which step a job label is in: -1 when the label says nothing known (the steps are then not shown). */
export function currentStepIndex(label: string): number {
  const text = label.toLowerCase();
  if (/brief/.test(text)) return 0;
  if (/planning|outline/.test(text)) return 1;
  if (/section/.test(text)) return 2;
  if (/diagram/.test(text)) return 3;
  if (/saving/.test(text)) return 4;
  return -1;
}

export function buildSteps(label: string | undefined): BuildStep[] {
  const at = currentStepIndex(label ?? "");
  if (at < 0) return [];
  const detail = /(\d+) of (\d+) sections/.exec(label ?? "");
  return ORDER.map((step, i) => ({
    ...step,
    state: i < at ? "done" : i === at ? "current" : "todo",
    ...(i === at && step.id === "sections" && detail ? { detail: `${detail[1]} of ${detail[2]}` } : {}),
  }));
}
