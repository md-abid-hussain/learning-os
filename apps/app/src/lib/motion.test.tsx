import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Reveal, StreamText } from "@/components/fx";
import { MOTION_STORAGE_KEY, MotionProvider, resolveLevel, useMotion } from "./motion";

function mockSystemReduced(reduced: boolean) {
  vi.stubGlobal("matchMedia", (q: string) => ({
    matches: reduced && q.includes("prefers-reduced-motion"),
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

function Probe() {
  const m = useMotion();
  return (
    <div>
      <span data-testid="level">{m.level}</span>
      <button onClick={() => m.setSetting("off")}>off</button>
    </div>
  );
}

beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.motion;
});

describe("resolveLevel", () => {
  it("only lets the system lower the level", () => {
    expect(resolveLevel("full", false)).toBe("full");
    expect(resolveLevel("full", true)).toBe("reduced");
    expect(resolveLevel("reduced", true)).toBe("reduced");
    expect(resolveLevel("off", true)).toBe("off");
    expect(resolveLevel("off", false)).toBe("off");
    expect(resolveLevel("reduced", false)).toBe("reduced");
  });
});

describe("MotionProvider", () => {
  it("defaults to full and honours prefers-reduced-motion", () => {
    mockSystemReduced(true);
    render(<MotionProvider><Probe /></MotionProvider>);
    expect(screen.getByTestId("level").textContent).toBe("reduced");
    expect(document.documentElement.dataset.motion).toBe("reduced");
  });

  it("stores the Motion setting and sets <html data-motion>", () => {
    mockSystemReduced(false);
    render(<MotionProvider><Probe /></MotionProvider>);
    expect(screen.getByTestId("level").textContent).toBe("full");
    act(() => screen.getByText("off").click());
    expect(screen.getByTestId("level").textContent).toBe("off");
    expect(localStorage.getItem(MOTION_STORAGE_KEY)).toBe("off");
    expect(document.documentElement.dataset.motion).toBe("off");
  });

  it("reads a stored setting on start", () => {
    mockSystemReduced(false);
    localStorage.setItem(MOTION_STORAGE_KEY, "reduced");
    render(<MotionProvider><Probe /></MotionProvider>);
    expect(screen.getByTestId("level").textContent).toBe("reduced");
  });
});

describe("fx wrappers are static when motion is off", () => {
  it("Reveal renders its children without an animated initial state", () => {
    mockSystemReduced(false);
    render(<MotionProvider initial="off"><Reveal><p>hello</p></Reveal></MotionProvider>);
    const el = screen.getByText("hello").parentElement as HTMLElement;
    expect(el.style.opacity).toBe("");
  });

  it("StreamText appends instantly (plain text node) when reduced", () => {
    mockSystemReduced(false);
    render(<MotionProvider initial="reduced"><StreamText text="one two three" /></MotionProvider>);
    expect(screen.getByText("one two three")).toBeTruthy();
  });
});
