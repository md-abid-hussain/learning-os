import { describe, expect, it } from "vitest";
import { CAPTURE_MESSAGES, captureTab, CaptureError } from "./tab";

const reasonOf = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e instanceof CaptureError ? e.reason : "other";
  }
  return "none";
};

describe("why a tab cannot be read", () => {
  it("a website whose address Chrome hides (no click on the extension there yet) asks for the click, not 'not a web page'", async () => {
    expect(await reasonOf(captureTab({ id: 7 } as chrome.tabs.Tab, "00000000-0000-0000-0000-000000000001", 1))).toBe("no-permission");
    expect(CAPTURE_MESSAGES["no-permission"]).toMatch(/click/i);
  });

  it("Chrome's own pages and local files are named as such", async () => {
    for (const url of ["chrome://extensions", "chrome://newtab/", "file:///C:/notes.txt"]) {
      expect(await reasonOf(captureTab({ id: 7, url } as chrome.tabs.Tab, "00000000-0000-0000-0000-000000000001", 1))).toBe("not-a-web-page");
    }
    expect(CAPTURE_MESSAGES["not-a-web-page"]).toMatch(/Open a website/);
  });
});
