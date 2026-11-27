import { describe, expect, it } from "vitest";
import { siteChips, siteLabel } from "./sites";

describe("siteChips", () => {
  it("shows a site once however many of its pages were used, and keeps the first page's address", () => {
    const chips = siteChips([
      { uri: "https://www.britannica.com/a", title: "britannica.com" },
      { uri: "https://khanacademy.org/x", title: "khanacademy.org" },
      { uri: "https://www.britannica.com/b", title: "Britannica.com" },
      { uri: "https://www.britannica.com/c", title: "britannica.com" },
    ]);
    expect(chips).toEqual([
      { label: "britannica.com", uri: "https://www.britannica.com/a" },
      { label: "khanacademy.org", uri: "https://khanacademy.org/x" },
    ]);
  });
  it("falls back to the host, tolerates a bad address, and stops at the limit", () => {
    expect(siteLabel({ uri: "https://metmuseum.org/p" })).toBe("metmuseum.org");
    expect(siteLabel({ uri: "not a url" })).toBe("not a url");
    expect(siteChips(Array.from({ length: 10 }, (_, i) => ({ uri: `https://s${i}.org/`, title: `s${i}` })), 6)).toHaveLength(6);
  });
});
