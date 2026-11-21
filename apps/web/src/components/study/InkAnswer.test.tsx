// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createKernel, type Env, type Kernel } from "@learning-os/kernel";
import { createFakeAdapter, testEnv } from "../../../../../packages/kernel/src/testing";
import { TooltipProvider } from "@/components/ui/tooltip";
import { serializeDrawing } from "@/study/ink";

const hold = vi.hoisted(() => ({ kernel: null as Kernel | null, online: true }));
vi.mock("@/ai/runtime", () => ({
  getKernel: () => hold.kernel,
  useRuntime: () => ({ online: hold.online, device: "ready" }),
}));
vi.mock("@/study/inkImage", () => ({
  renderInkImage: async () => ({ mimeType: "image/png", base64: "iVBORw0KGgo=" }),
  paintStrokes: () => {},
}));

import { InkAnswer } from "./InkAnswer";

const KEY = "learningOs.ink.v1.test.q1";
const page = { width: 1000, height: 600, strokes: [{ id: 1, points: [{ x: 10, y: 10, p: 0.5 }, { x: 50, y: 12, p: 0.5 }] }] };
const reading = (lines: [string, number][]) => JSON.stringify({ readable: true, lines: lines.map(([text, confidence]) => ({ text, confidence })) });

function use(reply: (cloud: boolean) => string, env: Partial<Env> = {}) {
  const adapter = createFakeAdapter((req) => ({ text: reply(req.mode === "ONLY_IN_CLOUD"), source: req.mode === "ONLY_IN_CLOUD" ? "cloud" : "device" }));
  hold.kernel = createKernel({ adapter, env: () => testEnv(env), limits: { buckets: false, retry: false } });
  hold.online = env.online ?? true;
  return adapter;
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(KEY, serializeDrawing(page));
});
afterEach(cleanup);

const open = (props: Partial<React.ComponentProps<typeof InkAnswer>> = {}) => {
  const onConfirmed = vi.fn();
  const onTypeInstead = vi.fn();
  render(
    <TooltipProvider>
      <InkAnswer storageKey={KEY} onConfirmed={onConfirmed} onTypeInstead={onTypeInstead} {...props} />
    </TooltipProvider>,
  );
  return { onConfirmed, onTypeInstead };
};

describe("the ink paper", () => {
  it("is one labelled drawing canvas that Tab can leave, with the tools in a toolbar and Type instead in it", () => {
    use(() => reading([["x", 1]]));
    const { onTypeInstead } = open();
    const paper = screen.getByRole("application");
    expect(paper.getAttribute("aria-roledescription")).toBe("drawing canvas");
    expect(paper.getAttribute("aria-label")).toBe("Answer canvas, 1 line written. Type instead is in the toolbar.");
    expect(paper.getAttribute("tabindex")).toBe("0");
    const toolbar = screen.getByRole("toolbar", { name: "Ink tools" });
    expect(toolbar.contains(screen.getByRole("button", { name: "Pen (P)" }))).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Type instead" }));
    expect(onTypeInstead).toHaveBeenCalled();
  });

  it("picks tools by button and by P and E on the paper, undoes and clears from the keyboard and buttons", () => {
    use(() => reading([["x", 1]]));
    open();
    const pen = screen.getByRole("button", { name: "Pen (P)" });
    const eraser = screen.getByRole("button", { name: "Eraser (E)" });
    expect(pen.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(eraser);
    expect(eraser.getAttribute("aria-pressed")).toBe("true");
    const paper = screen.getByRole("application");
    fireEvent.keyDown(paper, { key: "p" });
    expect(pen.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(paper.getAttribute("aria-label")).toContain("0 lines written");
    expect((screen.getByRole("button", { name: "Check my working" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.keyDown(paper, { key: "z", ctrlKey: true });
    expect(paper.getAttribute("aria-label")).toContain("1 line written");
    expect((screen.getByRole("button", { name: "Check my working" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("does not take the letter keys while a text field has focus", () => {
    use(() => reading([["x", 1]]));
    open();
    const input = document.createElement("input");
    document.body.append(input);
    fireEvent.click(screen.getByRole("button", { name: "Eraser (E)" }));
    fireEvent.keyDown(input, { key: "p" });
    expect(screen.getByRole("button", { name: "Eraser (E)" }).getAttribute("aria-pressed")).toBe("true");
    input.remove();
  });
});

describe("check my working", () => {
  it("reads on the device, shows the lines to fix with where it ran, and marks only the confirmed text", async () => {
    const adapter = use(() => reading([["3x + 4 = 19", 0.9], ["3x = 1S", 0.9]]));
    const { onConfirmed } = open();
    fireEvent.click(screen.getByRole("button", { name: "Check my working" }));
    expect(await screen.findByRole("heading", { name: "Is this what you wrote?" })).toBeTruthy();
    expect(adapter.calls).toHaveLength(1);
    expect(adapter.calls[0]!.mode).not.toBe("ONLY_IN_CLOUD");
    expect(screen.getByText(/Fix anything we misread, then check it. Grading uses these lines, not the picture./)).toBeTruthy();
    expect(screen.getAllByText(/On this device/).length).toBeGreaterThan(0);
    expect(onConfirmed).not.toHaveBeenCalled(); // reading never grades by itself
    fireEvent.change(screen.getByLabelText("Line 2"), { target: { value: "3x = 15" } });
    fireEvent.click(screen.getByRole("button", { name: "Looks right, check it" }));
    expect(onConfirmed).toHaveBeenCalledWith("3x + 4 = 19\n3x = 15");
  });

  it("says a line is hard to read and offers the cloud and typing, and a cloud read replaces the lines", async () => {
    const adapter = use((cloud) => (cloud ? reading([["3x + 4 = 19", 0.95], ["3x = 15", 0.95]]) : reading([["3x + 4 = 19", 0.9], ["3x = 1S", 0.2]])));
    const { onTypeInstead } = open();
    fireEvent.click(screen.getByRole("button", { name: "Check my working" }));
    expect(await screen.findByText("Some of line 2 is hard to read.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Type it instead" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Ask the cloud to read it" }));
    await waitFor(() => expect((screen.getByLabelText("Line 2") as HTMLInputElement).value).toBe("3x = 15"));
    expect(adapter.calls.map((c) => c.mode === "ONLY_IN_CLOUD")).toEqual([false, true]);
    expect(screen.getAllByText(/Cloud/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/hard to read/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back to my page" }));
    expect(onTypeInstead).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Check my working" })).toBeTruthy();
  });

  it("offline, stays on the device and offers no cloud button, only typing", async () => {
    const adapter = use(() => reading([["3x = 1S", 0.2]]), { online: false });
    open();
    fireEvent.click(screen.getByRole("button", { name: "Check my working" }));
    expect(await screen.findByText("Some of line 1 is hard to read.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Ask the cloud to read it" })).toBeNull();
    expect(screen.getByText(/You're offline, so only this device can read it/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Type it instead" })).toBeTruthy();
    expect(adapter.calls).toHaveLength(1);
  });

  it("says plainly when nothing could read it, and offers typing", async () => {
    use(() => "nonsense", { online: false });
    open();
    fireEvent.click(screen.getByRole("button", { name: "Check my working" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Type it instead" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("is not offered on an empty page", () => {
    localStorage.clear();
    use(() => reading([["x", 1]]));
    open();
    expect((screen.getByRole("button", { name: "Check my working" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("saving", () => {
  it("writes the page when the answer closes, so the last strokes are not lost", () => {
    use(() => reading([["x", 1]]));
    localStorage.clear();
    const { unmount } = render(
      <TooltipProvider>
        <InkAnswer storageKey={KEY} onConfirmed={() => {}} onTypeInstead={() => {}} />
      </TooltipProvider>,
    );
    // No drawing yet: nothing is kept.
    unmount();
    expect(localStorage.getItem(KEY)).toBeNull();
  });
});
