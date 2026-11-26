import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { GuestMoveDialog } from "./GuestMoveDialog";

describe("the guest-move question", () => {
  it("is a labelled, described modal dialog and starts on No", () => {
    render(<GuestMoveDialog onAnswer={() => undefined} />);
    const dialog = screen.getByRole("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.getAttribute("aria-labelledby")).toBeTruthy();
    expect(document.getElementById(dialog.getAttribute("aria-describedby")!)!.textContent).toMatch(/stay on this device/);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "No" }));
  });

  it("Escape answers nothing", () => {
    const answer = vi.fn();
    render(<GuestMoveDialog onAnswer={answer} />);
    const event = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    screen.getByRole("button", { name: "No" }).dispatchEvent(event);
    expect(answer).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(true);
  });

  it("Tab and Shift+Tab stay on the two buttons", () => {
    render(<GuestMoveDialog onAnswer={() => undefined} />);
    const yes = screen.getByRole("button", { name: "Yes" });
    const no = screen.getByRole("button", { name: "No" });
    no.focus();
    fireEvent.keyDown(no, { key: "Tab" });
    expect(document.activeElement).toBe(yes);
    fireEvent.keyDown(yes, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(no);
  });

  it("answers with the button pressed", () => {
    const answer = vi.fn();
    render(<GuestMoveDialog onAnswer={answer} />);
    fireEvent.click(screen.getByRole("button", { name: "Yes" }));
    fireEvent.click(screen.getByRole("button", { name: "No" }));
    expect(answer.mock.calls).toEqual([[true], [false]]);
  });
});
