import { describe, expect, it } from "vitest";
import { hasTextLayer, joinPages, pageReadTask, parsePageText } from "./read";

describe("reading images and PDFs into library text", () => {
  it("takes a model's page text and drops UNREADABLE or tiny answers", () => {
    expect(parsePageText("  Cells are the unit of life.\nThey divide.  ")).toBe("Cells are the unit of life.\nThey divide.");
    expect(parsePageText("UNREADABLE")).toBeNull();
    expect(parsePageText("unreadable.")).toBeNull();
    expect(parsePageText("ok")).toBeNull();
    expect(parsePageText("```text\nA long enough line of text\n```")).toBe("A long enough line of text");
  });

  it("joins pages with markers and skips empty ones, keeping page numbers", () => {
    expect(joinPages(["one", null, " three "])).toBe("[Page 1]\none\n\n[Page 3]\nthree");
    expect(joinPages([null, ""])).toBe("");
  });

  it("calls a PDF with little text a scan", () => {
    expect(hasTextLayer([])).toBe(false);
    expect(hasTextLayer(["x".repeat(400), "x".repeat(300)])).toBe(true);
    expect(hasTextLayer(["", "12", "x".repeat(10)])).toBe(false);
  });

  it("sends the page as an image part to the reading kind, with the image as data and no solving instructions", () => {
    const task = pageReadTask({ mimeType: "image/jpeg", base64: "AAAA" });
    expect(task.kind).toBe("source.read");
    expect(task.parts.map((p) => p.type)).toEqual(["text", "image"]);
  });
});
