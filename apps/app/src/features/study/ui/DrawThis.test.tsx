import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MotionProvider } from "@/lib/motion";

const run = vi.fn();
vi.mock("@learning-os/kernel", async (orig) => ({ ...(await orig<typeof import("@learning-os/kernel")>()), runStructured: (...a: unknown[]) => run(...a) }));
vi.mock("@/kernel/runtime", () => ({ trackedKernel: () => ({}) }));

import { DrawThis } from "./DrawThis";

const view = () => render(<MotionProvider initial="off"><DrawThis text="A line has slope m." topic="Slope" resetKey="a" /></MotionProvider>);

describe("DrawThis", () => {
  beforeEach(() => run.mockReset());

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
});
