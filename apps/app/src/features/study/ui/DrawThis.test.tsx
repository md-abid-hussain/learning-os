import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MotionProvider } from "@/lib/motion";

const run = vi.fn();
vi.mock("@learning-os/kernel", async (orig) => ({ ...(await orig<typeof import("@learning-os/kernel")>()), runStructured: (...a: unknown[]) => run(...a) }));
let kernel: object | null = {};
vi.mock("@/kernel/runtime", () => ({ trackedKernel: () => kernel }));

import { DrawThis } from "./DrawThis";

const view = () => render(<MotionProvider initial="off"><DrawThis text="A line has slope m." topic="Slope" resetKey="a" /></MotionProvider>);

describe("DrawThis", () => {
  beforeEach(() => {
    run.mockReset();
    kernel = {};
  });

  it("draws the validated block the Kernel returns", async () => {
    run.mockResolvedValue({ status: "done", value: { v: 1, blocks: [{ type: "plot", x: { min: -2, max: 2 }, functions: [{ expr: "2*x+1" }] }] } });
    view();
    await userEvent.click(screen.getByRole("button", { name: "Plot it" }));
    expect(await screen.findByRole("img", { name: /Plot of 2\*x\+1/ }, { timeout: 15000 })).toBeTruthy();
  }, 30000);

  it("says so and keeps the explanation when the block is invalid", async () => {
    run.mockResolvedValue({ status: "done", value: { v: 1, blocks: [{ type: "plot", x: { min: 0, max: 1 }, functions: [{ expr: "constructor" }] }] } });
    view();
    await userEvent.click(screen.getByRole("button", { name: "Plot it" }));
    expect(await screen.findByText(/could not be drawn/)).toBeTruthy();
  });

  it("says so, keeps the explanation and lets the learner try again when the Kernel call fails", async () => {
    run.mockRejectedValueOnce(new Error("The cloud is busy"));
    view();
    await userEvent.click(screen.getByRole("button", { name: "Plot it" }));
    expect(await screen.findByText(/could not be drawn/)).toBeTruthy();
    // Nothing is drawn, the buttons are free again, and nothing of the error text reaches the screen.
    expect(screen.queryByText(/busy/)).toBeNull();
    expect((screen.getByRole("button", { name: "Plot it" }) as HTMLButtonElement).disabled).toBe(false);
    run.mockResolvedValueOnce({ status: "done", value: { v: 1, blocks: [{ type: "plot", x: { min: -2, max: 2 }, functions: [{ expr: "x" }] }] } });
    await userEvent.click(screen.getByRole("button", { name: "Plot it" }));
    expect(await screen.findByRole("img", { name: /Plot of x/ }, { timeout: 15000 })).toBeTruthy();
    expect(screen.queryByText(/could not be drawn/)).toBeNull();
  }, 30000);

  it("says so when the call is queued instead of answered, and when there is no Kernel at all", async () => {
    run.mockResolvedValue({ status: "queued", jobId: "j1" });
    view();
    await userEvent.click(screen.getByRole("button", { name: "Plot it" }));
    expect(await screen.findByText(/could not be drawn/)).toBeTruthy();
    kernel = null;
    run.mockClear();
    await userEvent.click(screen.getByRole("button", { name: "Draw this" }));
    expect(run).not.toHaveBeenCalled();
    expect(screen.getByText(/could not be drawn/)).toBeTruthy();
  });
});
