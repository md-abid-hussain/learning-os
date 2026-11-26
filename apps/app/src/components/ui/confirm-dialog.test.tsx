// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ConfirmDialog } from "./confirm-dialog";

const open = (over: Partial<Parameters<typeof ConfirmDialog>[0]> = {}) => {
  const props = { open: true, onOpenChange: vi.fn(), title: "Remove Asha?", body: "She loses access to this class.", keep: "Keep", confirm: "Remove", onConfirm: vi.fn(), ...over };
  render(<ConfirmDialog {...props} />);
  return props;
};

describe("ConfirmDialog", () => {
  it("is a labelled alert dialog that starts on the safe choice", () => {
    open();
    const dialog = screen.getByRole("alertdialog", { name: "Remove Asha?" });
    expect(dialog.getAttribute("aria-describedby")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Keep" }));
  });

  it("confirms only on the confirming button, and Escape cancels", () => {
    const p = open();
    fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });
    expect(p.onConfirm).not.toHaveBeenCalled();
    expect(p.onOpenChange).toHaveBeenCalledWith(false);
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(p.onConfirm).toHaveBeenCalledOnce();
  });
});
