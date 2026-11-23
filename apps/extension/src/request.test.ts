import { describe, expect, it } from "vitest";
import { MAX_SELECTION_CHARS, MENU, actionForMenu, cleanSelection, toPending } from "./request";

describe("request", () => {
  it("maps each menu item to its action and ignores others", () => {
    expect(actionForMenu(MENU.explain.id)).toBe("explain");
    expect(actionForMenu(MENU.quiz.id)).toBe("quiz");
    expect(actionForMenu(MENU.save.id)).toBe("save");
    expect(actionForMenu("something-else")).toBeNull();
    expect(actionForMenu(7)).toBeNull();
  });

  it("collapses whitespace and cuts a huge selection", () => {
    expect(cleanSelection("  a \n\n b\t c ")).toBe("a b c");
    const long = cleanSelection("word ".repeat(2_000));
    expect(long.length).toBeLessThanOrEqual(MAX_SELECTION_CHARS + 1);
    expect(long.endsWith("…")).toBe(true);
  });

  it("makes no request from an empty selection", () => {
    expect(toPending("explain", "   ", { url: "https://x.test" })).toBeNull();
    expect(toPending("explain", undefined, {})).toBeNull();
  });

  it("records the page and a fresh timestamp", () => {
    expect(toPending("quiz", "Hello", { url: "https://x.test/a", title: " T " }, 5)).toEqual({ action: "quiz", text: "Hello", url: "https://x.test/a", title: "T", at: 5 });
  });
});
