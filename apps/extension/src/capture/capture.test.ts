import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { addCapture, answerExternal, cleanText, isCapturableUrl, markHandedOff, toCapture } from "./inbox";
import { excerptOf, indexPage, passagesOf, snippetOf } from "./pageAsk";
import { MAX_CAPTURE_CHARS, MAX_INBOX, type Capture } from "./types";

const cap = (id: string, url = `https://example.org/${id}`, text = "Some text about photosynthesis."): Capture => ({ id, url, title: id, text, headings: [], capturedAt: 1 });
const words = (n: number, w: string) => Array.from({ length: n }, (_, i) => `${w}${i % 40}`).join(" ");

describe("reading a page", () => {
  it("collapses whitespace inside paragraphs and keeps paragraphs apart", () => {
    expect(cleanText("  a   b \n c \n\n\n d  ")).toBe("a b c\n\nd");
  });
  it("stays under the limit on a paragraph end", () => {
    const text = Array.from({ length: 2000 }, (_, i) => `paragraph ${i} ${words(30, "w")}`).join("\n\n");
    const out = cleanText(text);
    expect(out.length).toBeLessThanOrEqual(MAX_CAPTURE_CHARS);
    expect(out.endsWith("w29")).toBe(true);
  });
  it("only web pages can be captured", () => {
    expect(isCapturableUrl("https://a.org/x")).toBe(true);
    for (const bad of ["chrome://extensions", "file:///c/x.html", "javascript:alert(1)", "data:text/html,hi", undefined, ""]) expect(isCapturableUrl(bad)).toBe(false);
  });
  it("refuses a page with no text or a non-web address", () => {
    expect(toCapture({ url: "https://a.org", title: "", text: "  ", headings: [] }, "1", 1)).toBeNull();
    expect(toCapture({ url: "chrome://x", title: "t", text: "hello", headings: [] }, "1", 1)).toBeNull();
    expect(toCapture({ url: "https://a.org/p", title: "", text: "hello", headings: [] }, "1", 1)?.title).toBe("a.org");
  });
});

describe("the inbox", () => {
  it("keeps the newest capture of an address, newest first, and never more than the cap", () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.integer({ min: 0, max: 40 }), fc.uuid()), { maxLength: 80 }), (items) => {
        let list: Capture[] = [];
        for (const [n, id] of items) list = addCapture(list, cap(id, `https://example.org/${n}`));
        expect(list.length).toBeLessThanOrEqual(MAX_INBOX);
        expect(new Set(list.map((c) => c.url)).size).toBe(list.length);
        expect(new Set(list.map((c) => c.id)).size).toBe(list.length);
        if (items.length) expect(list[0]!.id).toBe(items[items.length - 1]![1]);
      }),
    );
  });
  it("marks a capture handed off once", () => {
    const list = markHandedOff([cap("a")], "a", 5);
    expect(list[0]!.handedOffAt).toBe(5);
    expect(markHandedOff(list, "a", 9)[0]!.handedOffAt).toBe(5);
  });
});

describe("what the app may ask", () => {
  const inbox = [cap("a"), cap("b")];
  it("lists what is waiting, without the page text", () => {
    const { reply } = answerExternal({ type: "inbox.list" }, markHandedOff(inbox, "a", 1), 2);
    expect(reply).toMatchObject({ ok: true, items: [{ id: "b", chars: 31 }] });
    expect(JSON.stringify(reply)).not.toContain("photosynthesis");
  });
  it("gives one capture with its text", () => {
    const { reply } = answerExternal({ type: "inbox.get", id: "b" }, inbox, 2);
    expect(reply).toMatchObject({ ok: true, capture: { id: "b", text: "Some text about photosynthesis." } });
  });
  it("acknowledges a pull and keeps the capture", () => {
    const { reply, inbox: after } = answerExternal({ type: "inbox.ack", id: "a" }, inbox, 7);
    expect(reply).toEqual({ ok: true });
    expect(after.find((c) => c.id === "a")?.handedOffAt).toBe(7);
    expect(after).toHaveLength(2);
  });
  it("rejects unknown ids and malformed messages without changing anything", () => {
    expect(answerExternal({ type: "inbox.get", id: "zzz" }, inbox, 1).reply).toEqual({ ok: false, error: "not-found" });
    for (const bad of [null, "inbox.list", {}, { type: "inbox.delete", id: "a" }, { type: "inbox.get" }, { type: "inbox.get", id: 4 }]) {
      const out = answerExternal(bad, inbox, 1);
      expect(out.reply).toEqual({ ok: false, error: "bad-request" });
      expect(out.inbox).toEqual(inbox);
    }
  });
});

describe("searching a captured page", () => {
  const text = [`Introduction. ${words(150, "intro")}`, `Plants make sugar from light in photosynthesis. Chlorophyll absorbs red and blue light. ${words(150, "plant")}`, `Mitochondria release energy. ${words(150, "cell")}`].join("\n\n");
  const passages = passagesOf({ id: "c1", text });
  it("cuts into passages with stable ids", () => {
    expect(passages.length).toBeGreaterThan(1);
    expect(passagesOf({ id: "c1", text }).map((p) => p.id)).toEqual(passages.map((p) => p.id));
    expect(passages.every((p) => p.sourceId === "cap-c1")).toBe(true);
  });
  it("finds the passage that holds the words", () => {
    const hit = indexPage(passages).search("chlorophyll light", 3)[0]!;
    expect(hit.passage.text).toContain("Chlorophyll");
    expect(excerptOf(hit.passage, "chlorophyll light")).toContain("Chlorophyll");
    expect(indexPage(passages).search("zebra", 3)).toEqual([]);
  });
  it("makes a snippet from the opening of the first paragraph, at a word end", () => {
    const snippet = snippetOf({ text: `${words(40, "word")}\n\nsecond` }, 60);
    expect(snippet.length).toBeLessThanOrEqual(60);
    expect(text.includes("second") && snippet.includes("second")).toBe(false);
    expect(snippet).toMatch(/word\d+$/);
  });
});
