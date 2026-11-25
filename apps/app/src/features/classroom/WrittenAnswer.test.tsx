import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/features/study/ui/InkAnswer", () => ({
  InkAnswer: ({ onConfirmed, onTypeInstead }: { onConfirmed(a: string): void; onTypeInstead(): void }) => (
    <div>
      <button onClick={() => onConfirmed("read line one\nline two")}>confirm ink</button>
      <button onClick={onTypeInstead}>type instead</button>
    </div>
  ),
}));
import { WrittenAnswer } from "./TestTake";

function Harness({ start = "" }: { start?: string }) {
  const [v, setV] = useState(start);
  return <WrittenAnswer inkKey="k" rows={4} value={v} onChange={setV} className="" />;
}

describe("WrittenAnswer", () => {
  beforeEach(() => localStorage.clear());
  it("reopens in Write when unconfirmed strokes are saved for the question", () => {
    localStorage.setItem("k", JSON.stringify({ v: 1, width: 100, height: 100, strokes: [{ id: 1, points: [{ x: 1, y: 1, p: 0.5 }] }] }));
    render(<Harness />);
    expect(screen.getByRole("radio", { name: "Write" }).getAttribute("aria-checked")).toBe("true");
  });
  it("types by default", () => {
    render(<Harness />);
    fireEvent.change(screen.getByLabelText("Your answer"), { target: { value: "hello" } });
    expect((screen.getByLabelText("Your answer") as HTMLTextAreaElement).value).toBe("hello");
  });
  it("puts the confirmed handwriting into the text answer and returns to typing", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("radio", { name: "Write" }));
    fireEvent.click(screen.getByText("confirm ink"));
    expect((screen.getByLabelText("Your answer") as HTMLTextAreaElement).value).toBe("read line one\nline two");
  });
  it("adds to what was typed, and Type instead goes back without changing it", () => {
    render(<Harness start="typed" />);
    fireEvent.click(screen.getByRole("radio", { name: "Write" }));
    fireEvent.click(screen.getByText("type instead"));
    expect((screen.getByLabelText("Your answer") as HTMLTextAreaElement).value).toBe("typed");
    fireEvent.click(screen.getByRole("radio", { name: "Write" }));
    fireEvent.click(screen.getByText("confirm ink"));
    expect((screen.getByLabelText("Your answer") as HTMLTextAreaElement).value).toBe("typed\nread line one\nline two");
  });
});
