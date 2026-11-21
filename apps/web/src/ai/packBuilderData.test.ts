import { describe, expect, it } from "vitest";
import { loadProfiles, loadPromptSet } from "./packBuilderData";

describe("Pack Builder data", () => {
  it("loads every prompt file from the repository's prompts folder", () => {
    const prompts = loadPromptSet();
    expect(Object.keys(prompts).sort()).toEqual(["common", "detect", "diagram", "outline", "section", "verify"]);
    expect(prompts.section.template).toContain("{{conceptTitle}}");
  });

  it("loads the shipped subject profiles", () => {
    expect(loadProfiles().map((p) => p.id).sort()).toEqual(["general", "humanities", "languages", "medicine", "programming", "school-maths", "science"]);
  });
});
