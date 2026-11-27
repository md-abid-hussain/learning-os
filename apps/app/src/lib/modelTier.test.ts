import { describe, expect, it } from "vitest";
import { withoutModelTier } from "./modelTier";

describe("withoutModelTier", () => {
  it("drops a trailing tier in brackets, any case", () => {
    expect(withoutModelTier("Gettysburg Address (Argon)")).toBe("Gettysburg Address");
    expect(withoutModelTier("Linear equations (hydrogen) ")).toBe("Linear equations");
    expect(withoutModelTier("Algebra [Gemini 4 Argon]")).toBe("Algebra");
  });
  it("leaves other titles alone, including a tier word inside the title", () => {
    expect(withoutModelTier("Argon in the atmosphere")).toBe("Argon in the atmosphere");
    expect(withoutModelTier("Noble gases (neon, argon)")).toBe("Noble gases (neon, argon)");
    expect(withoutModelTier("(Argon)")).toBe("(Argon)");
  });
});
