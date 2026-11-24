import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { db } from "@/data/db";
import { StoredSearchSuggestions, entryDocument, readSearchEntry, removeSearchEntry, saveSearchEntry } from "./SearchSuggestions";

describe("Search suggestions", () => {
  it("keeps Google's markup unchanged inside a frame that cannot run script", async () => {
    const html = '<div class="container"><a class="chip" href="https://www.google.com/search?q=cells">cells</a></div>';
    expect(entryDocument(html)).toContain(html);
    await saveSearchEntry("src-1", html);
    render(<StoredSearchSuggestions id="src-1" />);
    const frame = await screen.findByTitle("Google Search suggestions");
    expect(frame.getAttribute("sandbox")).toBe("allow-popups allow-popups-to-escape-sandbox");
    expect(frame.getAttribute("sandbox")).not.toContain("allow-scripts");
    expect(frame.getAttribute("srcdoc")).toContain(html);
  });

  it("shows nothing when there is none, and forgets it when asked", async () => {
    await saveSearchEntry("m-1", undefined);
    expect(await readSearchEntry("m-1")).toBeUndefined();
    await saveSearchEntry("m-2", "<b>x</b>");
    await removeSearchEntry("m-2");
    expect(await readSearchEntry("m-2")).toBeUndefined();
    await db.kv.clear();
  });
});
