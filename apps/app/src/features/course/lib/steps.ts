/**
 * The named steps of a unit build (design system 5.4): Study brief, Outline, Sections (n of m), Diagrams, Checking answers,
 * Saving. They are derived from the saved checkpoint by `unitState.ts`, never read back from a progress label, so a reload
 * shows the same steps.
 */
export type StepState = "done" | "current" | "todo";
export interface BuildStep {
  id: "brief" | "outline" | "sections" | "diagrams" | "checks" | "saving";
  label: string;
  state: StepState;
  detail?: string;
}
