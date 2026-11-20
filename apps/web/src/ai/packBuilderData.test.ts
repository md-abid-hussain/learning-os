import { describe, expect, it } from "vitest";
import { loadProfiles, loadPromptSet } from "./packBuilderData";

describe("Pack Builder data", () => {
  it("loads every prompt file from the repository's prompts folder", () => {
    const prompts = loadPromptSet();
    expect(Object.keys(prompts).sort()).toEqual(["common", "diagram", "outline", "section", "verify"]);
    expect(prompts.section.template).toContain("{{conceptTitle}}");
  });

  it("loads the three shipped subject profiles", () => {
    expect(loadProfiles().map((p) => p.id).sort()).toEqual(["medicine", "programming", "school-maths"]);
  });
});
