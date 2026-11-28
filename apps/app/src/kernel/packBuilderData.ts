import { parseProfiles, parsePromptSet, type PromptSet, type SubjectProfile } from "@learning-os/pack-builder";

/*
 * The repository's `prompts/` folder is the source of truth for the Pack Builder's prompts and subject profiles (ADR-005).
 * Vite reads the JSON files at build time; Remote Config can override them later by passing a different set to the builder.
 */
const promptFiles = import.meta.glob("../../../../prompts/pack-builder/*.json", { eager: true, import: "default" }) as Record<string, unknown>;
const profileFiles = import.meta.glob("../../../../prompts/profiles/*.json", { eager: true, import: "default" }) as Record<string, unknown>;

const fileNamed = (files: Record<string, unknown>, name: string): unknown => Object.entries(files).find(([path]) => path.endsWith(`/${name}.json`))?.[1];

export function loadPromptSet(): PromptSet {
  return parsePromptSet({
    common: fileNamed(promptFiles, "common"),
    outline: fileNamed(promptFiles, "outline"),
    section: fileNamed(promptFiles, "section"),
    diagram: fileNamed(promptFiles, "diagram"),
    verify: fileNamed(promptFiles, "verify"),
    detect: fileNamed(promptFiles, "detect"),
  });
}

export function loadProfiles(): SubjectProfile[] {
  return Object.values(parseProfiles(Object.values(profileFiles)));
}
