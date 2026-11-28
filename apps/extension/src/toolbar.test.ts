import { describe, expect, it, vi } from "vitest";
import { openFromToolbar, TOOLBAR_KEY } from "./toolbar";

const fakeApi = () => {
  const calls: string[] = [];
  return {
    calls,
    api: {
      sidePanel: { open: vi.fn(async () => void calls.push("open")) },
      session: { set: vi.fn(async () => void calls.push("note")) },
    },
  };
};

describe("the toolbar button", () => {
  it("opens the panel in the clicked window first, then notes the click so an open panel reads the tab again", () => {
    const { api, calls } = fakeApi();
    openFromToolbar({ id: 7, windowId: 3 }, api, 1_000);
    expect(api.sidePanel.open).toHaveBeenCalledWith({ windowId: 3 });
    expect(api.session.set).toHaveBeenCalledWith({ [TOOLBAR_KEY]: { tabId: 7, at: 1_000 } });
    // Synchronously, in the click's gesture: nothing is awaited before the panel is asked to open.
    expect(calls).toEqual(["open", "note"]);
  });

  it("without a window there is no panel to open, but the click is still noted", () => {
    const { api } = fakeApi();
    openFromToolbar({ id: undefined, windowId: undefined } as never, api, 5);
    expect(api.sidePanel.open).not.toHaveBeenCalled();
    expect(api.session.set).toHaveBeenCalledWith({ [TOOLBAR_KEY]: { tabId: null, at: 5 } });
  });

  it("a refused open never throws out of the click handler", async () => {
    const api = { sidePanel: { open: vi.fn(async () => Promise.reject(new Error("no gesture"))) }, session: { set: vi.fn(async () => Promise.reject(new Error("quota"))) } };
    expect(() => openFromToolbar({ id: 1, windowId: 1 }, api)).not.toThrow();
    await new Promise((r) => setTimeout(r, 0));
  });
});
