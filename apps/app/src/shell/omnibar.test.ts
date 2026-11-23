import { describe, expect, it, vi } from "vitest";
import { isOmnibarShortcut, openOmnibar } from "./omnibar";

function key(init: KeyboardEventInit, target?: HTMLElement): KeyboardEvent {
  const e = new KeyboardEvent("keydown", init);
  if (target) Object.defineProperty(e, "target", { value: target });
  return e;
}

describe("omnibar shortcut", () => {
  it("opens on Cmd or Ctrl+K", () => {
    expect(isOmnibarShortcut(key({ key: "k", metaKey: true }))).toBe(true);
    expect(isOmnibarShortcut(key({ key: "K", ctrlKey: true }))).toBe(true);
  });
  it("opens on / only when no text field has focus", () => {
    expect(isOmnibarShortcut(key({ key: "/" }, document.createElement("div")))).toBe(true);
    expect(isOmnibarShortcut(key({ key: "/" }, document.createElement("input")))).toBe(false);
    expect(isOmnibarShortcut(key({ key: "/" }, document.createElement("textarea")))).toBe(false);
  });
  it("ignores other keys", () => {
    expect(isOmnibarShortcut(key({ key: "a" }))).toBe(false);
  });
  it("openOmnibar dispatches a request with its options", () => {
    const fn = vi.fn();
    window.addEventListener("los:omnibar", fn);
    openOmnibar({ voice: true });
    expect((fn.mock.calls[0]![0] as CustomEvent).detail).toEqual({ voice: true });
    window.removeEventListener("los:omnibar", fn);
  });
});
