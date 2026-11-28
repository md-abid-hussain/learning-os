import type { CourseKind } from "@learning-os/schema";

export const KIND_LABELS: Record<CourseKind, string> = {
  concepts: "Concepts",
  coding: "Coding",
  "maths-science": "Maths and science",
  languages: "Languages",
  "hands-on": "Hands-on skills",
};

export const LEVEL_LABELS = { beginner: "Beginner", intermediate: "Intermediate", advanced: "Advanced" } as const;

/** A stored kind (one of ours, or older free text) as a label. */
export const kindLabel = (kind: string | undefined): string | undefined => (kind ? (KIND_LABELS as Record<string, string>)[kind] ?? kind : undefined);
