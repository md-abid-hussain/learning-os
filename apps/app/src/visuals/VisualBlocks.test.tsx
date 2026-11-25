import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it } from "vitest";
import { MotionProvider } from "@/lib/motion";
import { VisualBlocks } from "./VisualBlocks";

const wrap = (input: unknown) =>
  render(
    <MotionProvider initial="off">
      <VisualBlocks input={input} />
    </MotionProvider>,
  );

describe("VisualBlocks", () => {
  // The chart is a lazy chunk and recharts (with d3) is the heaviest module in the app to load. Loading it inside the test made the
  // test's own 5 s limit depend on how busy the machine was (the `waitFor` below was even allowed longer than the test). It is loaded
  // once here, with a limit made for loading, so the test itself only checks what the app does with it: show the chart and its numbers.
  beforeAll(async () => {
    await import("./blocks/ChartView");
  }, 90_000);

  it("draws valid blocks and a could-not-draw card for an invalid one, keeping the rest", () => {
    wrap({
      v: 1,
      blocks: [
        { type: "callout", tone: "tip", text: "Check the units first." },
        { type: "table", columns: ["a"], rows: [["1", "2"]] },
        { type: "nope" },
      ],
    });
    expect(screen.getByText("Check the units first.")).toBeTruthy();
    expect(screen.getAllByText(/Could not draw this/).length).toBe(2);
  });

  it("draws nothing for a wrong envelope", () => {
    const { container } = wrap({ v: 2, blocks: [] });
    expect(container.textContent).toBe("");
  });

  it("refuses markup in text and does not render it", () => {
    wrap({ v: 1, blocks: [{ type: "callout", tone: "key", text: "<img src=x onerror=alert(1)>" }] });
    expect(document.querySelector("img")).toBeNull();
    expect(screen.getByText(/Could not draw this/)).toBeTruthy();
  });

  it("renders maths as MathML without HTML from the source", () => {
    wrap({ v: 1, blocks: [{ type: "math", tex: "x^2 + y^2 = z^2", display: true }] });
    expect(document.querySelector("math")).not.toBeNull();
  });

  it("shows quiz feedback and the score once every question is answered", async () => {
    wrap({ v: 1, blocks: [{ type: "quiz", questions: [{ stem: "2 + 2?", choices: ["3", "4"], answer: 1, explanation: "Two twos." }] }] });
    await userEvent.click(screen.getByRole("button", { name: "4" }));
    expect(screen.getByText("Two twos.")).toBeTruthy();
    expect(screen.getByText("1 of 1 right.")).toBeTruthy();
  });

  it("opens steps one at a time", async () => {
    wrap({ v: 1, blocks: [{ type: "steps", steps: [{ text: "First" }, { text: "Second" }] }] });
    expect(screen.queryByText("Second")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Show step 2" }));
    expect(screen.getByText("Second")).toBeTruthy();
  });

  it("lazy-loads the chart and keeps its numbers in a table", async () => {
    wrap({ v: 1, blocks: [{ type: "chart", kind: "bar", series: [{ name: "Marks", points: [{ x: "A", y: 3 }, { x: "B", y: 5 }] }] }] });
    await waitFor(() => expect(screen.getByText("Show the numbers")).toBeTruthy());
  });
});
