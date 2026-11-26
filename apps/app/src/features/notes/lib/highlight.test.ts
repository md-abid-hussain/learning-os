import { describe, expect, it } from "vitest";
import { findTextRange, paintRanges } from "./highlight";

const reader = (html: string) => {
  const el = document.createElement("div");
  el.innerHTML = html;
  document.body.append(el);
  return el;
};

describe("finding a saved highlight in the reader", () => {
  it("finds words across inline markup and line breaks", () => {
    const el = reader("<p>Stroke volume is <strong>end-diastolic\n volume</strong> minus end-systolic volume.</p>");
    const range = findTextRange(el, "end-diastolic volume minus");
    expect(range?.toString().replace(/\s+/g, " ")).toBe("end-diastolic volume minus");
  });

  it("finds words that run from one paragraph into the next", () => {
    const el = reader("<p>First part ends here.</p><p>Second part begins.</p>");
    expect(findTextRange(el, "ends here.\n\nSecond part")?.toString()).toContain("Second part");
  });

  it("returns null when the words are not on the page, or the quote is blank", () => {
    const el = reader("<p>Preload is stretch.</p>");
    expect(findTextRange(el, "afterload")).toBeNull();
    expect(findTextRange(el, "   ")).toBeNull();
  });

  it("painting is a no-op where the browser has no Highlight API", () => {
    expect(() => paintRanges("x", [])()).not.toThrow();
  });
});
