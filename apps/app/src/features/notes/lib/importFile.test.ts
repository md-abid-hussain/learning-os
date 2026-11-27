import { describe, expect, it } from "vitest";
import { NOTE_TEXT_MAX } from "@/data/notes";
import { docxXmlToMarkdown, draftFrom, importFile, importKind, photoReadTask, readDocx } from "./importFile";

/** A zip with stored (uncompressed) entries, which is all the reader needs to be tested. */
function storedZip(entries: Record<string, string>): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder();
  const locals: number[] = [];
  const central: number[] = [];
  const u16 = (n: number) => [n & 0xff, (n >> 8) & 0xff];
  const u32 = (n: number) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >>> 24) & 0xff];
  let count = 0;
  for (const [name, text] of Object.entries(entries)) {
    const nameBytes = [...enc.encode(name)];
    const data = [...enc.encode(text)];
    const offset = locals.length;
    locals.push(...u32(0x04034b50), ...u16(20), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(data.length), ...u32(data.length), ...u16(nameBytes.length), ...u16(0), ...nameBytes, ...data);
    central.push(...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(data.length), ...u32(data.length), ...u16(nameBytes.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset), ...nameBytes);
    count += 1;
  }
  const eocd = [...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(count), ...u16(count), ...u32(central.length), ...u32(locals.length), ...u16(0)];
  return new Uint8Array([...locals, ...central, ...eocd]);
}

const DOC = `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>CPU scheduling</w:t></w:r></w:p>
<w:p><w:r><w:t xml:space="preserve">Round robin gives each process a </w:t></w:r><w:r><w:t>time slice.</w:t></w:r></w:p>
<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/></w:numPr></w:pPr><w:r><w:t>FCFS</w:t></w:r></w:p>
<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Policy</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Pre-emptive</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
</w:body></w:document>`;

describe("importing a file as a note", () => {
  it("knows the kinds it takes", () => {
    expect(importKind({ name: "a.PDF", type: "" })).toBe("pdf");
    expect(importKind({ name: "a.docx", type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" })).toBe("docx");
    expect(importKind({ name: "a.md", type: "" })).toBe("text");
    expect(importKind({ name: "p.jpg", type: "image/jpeg" })).toBe("image");
    expect(importKind({ name: "a.pptx", type: "" })).toBeNull();
  });

  it("heads the draft with the file name and keeps the text", () => {
    const draft = draftFrom("os_week_3.md", "Line one\r\n\r\n\r\n\r\nLine two");
    expect(draft.trimmed).toBe(false);
    expect(draft.text).toBe("# os week 3\n\n_From the file os_week_3.md_\n\nLine one\n\nLine two");
  });

  it("cuts a long file to what one note holds, and says so", () => {
    const draft = draftFrom("long.txt", "word ".repeat(10_000));
    expect(draft.trimmed).toBe(true);
    expect(draft.text.length).toBeLessThanOrEqual(NOTE_TEXT_MAX);
    expect(draft.text).toMatch(/keeps the start/);
  });

  it("reads a Word file's headings, paragraphs, lists and tables as Markdown", async () => {
    expect(docxXmlToMarkdown(DOC)).toBe("## CPU scheduling\n\nRound robin gives each process a time slice.\n\n- FCFS\n\n| Policy | Pre-emptive |");
    const zip = storedZip({ "[Content_Types].xml": "<Types/>", "word/document.xml": DOC });
    expect(await readDocx(new Blob([zip]))).toContain("## CPU scheduling");
  });

  it("refuses a broken Word file and an unknown kind with a plain message", async () => {
    await expect(readDocx(new Blob([new Uint8Array([1, 2, 3])]))).rejects.toThrow(/could not be opened/);
    await expect(importFile(new File(["x"], "slides.pptx"))).rejects.toThrow(/can't be imported/);
  });

  it("imports a text file", async () => {
    const draft = await importFile(new File(["Paging splits memory into frames."], "paging.txt", { type: "text/plain" }));
    expect(draft.text).toContain("# paging");
    expect(draft.text).toContain("Paging splits memory");
  });

  it("reads a photo on the cloud when it can, and the usual way when it can't", () => {
    const photo = { mimeType: "image/jpeg" as const, base64: "AAAA" };
    expect(photoReadTask(photo, () => ({ action: "run", target: "cloud" })).needs).toEqual(["learner-chose-cloud"]);
    expect(photoReadTask(photo, () => ({ action: "reject" })).needs).toBeUndefined();
  });
});
