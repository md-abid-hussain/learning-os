import fc from "fast-check";
import { PackSchema } from "@learning-os/schema";
import { describe, expect, it } from "vitest";
import { canBuild, classifyFile, FILE_ERRORS, needsCloudReading, newPackId, pastedText, pasteRow, type SourceRow } from "./sources";

const file = (name: string, type: string, size = 1000) => ({ name, type, size });
const row = (over: Partial<SourceRow>): SourceRow => ({ id: "a", kind: "pdf", name: "a.pdf", status: "ready", meta: "", ...over });

describe("classifyFile", () => {
  it("accepts PDFs and photos", () => {
    expect(classifyFile(file("ch4.pdf", "application/pdf"))).toBe("pdf");
    expect(classifyFile(file("board.JPG", ""))).toBe("image");
    expect(classifyFile(file("x", "image/png"))).toBe("image");
  });
  it("says why a zip, a video or an oversized file is refused, in plain words", () => {
    expect(classifyFile(file("a.zip", "application/zip"))).toEqual({ unsupported: FILE_ERRORS.zip });
    expect(classifyFile(file("lecture.mp4", "video/mp4"))).toEqual({ unsupported: FILE_ERRORS.media });
    expect(classifyFile(file("big.pdf", "application/pdf", 80 * 1024 * 1024))).toEqual({ unsupported: FILE_ERRORS.tooLargePdf });
    expect(classifyFile(file("notes.docx", ""))).toEqual({ unsupported: FILE_ERRORS.other });
  });
});

describe("what a build needs", () => {
  it("builds only when something is ready and nothing is reading or in error", () => {
    expect(canBuild([])).toBe(false);
    expect(canBuild([row({})])).toBe(true);
    expect(canBuild([row({}), row({ id: "b", status: "reading" })])).toBe(false);
    expect(canBuild([row({}), row({ id: "b", status: "error" })])).toBe(false);
  });
  it("sends a PDF or a photo to the cloud, and reads only pasted text on the device", () => {
    const pasted = pasteRow("Osmosis is the movement of water.")!;
    expect(needsCloudReading([pasted])).toBe(false);
    expect(needsCloudReading([pasted, row({})])).toBe(true);
    expect(pastedText([pasted, row({ source: { kind: "text", id: "x", text: "from a pdf" } })])).toBe("Osmosis is the movement of water.");
  });
  it("makes no row from blank text", () => {
    expect(pasteRow("   \n ")).toBeNull();
    expect(pasteRow("one two three")?.meta).toBe("3 words · Ready");
  });
});

describe("newPackId", () => {
  it("always yields an id the pack schema accepts, whatever the title", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 120 }), fc.double({ min: 0, max: 0.999999, noNaN: true }), (title, r) => {
        const id = newPackId(title, () => r);
        expect(id).toMatch(/^[a-z0-9][a-z0-9_-]{0,63}$/);
        expect(PackSchema.shape.id.safeParse(id).success).toBe(true);
      }),
    );
  });
  it("is readable and differs between calls", () => {
    expect(newPackId("Linear equations", () => 0.5)).toMatch(/^linear-equations-/);
    expect(newPackId("Linear equations", () => 0.1)).not.toBe(newPackId("Linear equations", () => 0.9));
  });
});
