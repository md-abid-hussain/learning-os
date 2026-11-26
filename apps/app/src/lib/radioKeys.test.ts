import { afterEach, describe, expect, it, vi } from "vitest";
import { installRadioKeys } from "./radioKeys";

function group(disabledAt?: number) {
  document.body.innerHTML = `<div role="radiogroup">${[0, 1, 2]
    .map((i) => `<button type="button" role="radio" aria-checked="false" ${i === disabledAt ? "disabled" : ""} id="r${i}"></button>`)
    .join("")}</div><button id="outside"></button>`;
  const radios = [0, 1, 2].map((i) => document.getElementById(`r${i}`)!);
  const clicked = vi.fn();
  radios.forEach((r) => r.addEventListener("click", () => clicked(r.id)));
  return { radios, clicked };
}
const press = (el: HTMLElement, key: string) => el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));

describe("radio group arrow keys", () => {
  let off = () => {};
  afterEach(() => off());

  it("moves focus and selects, wrapping at the ends", () => {
    off = installRadioKeys();
    const { radios, clicked } = group();
    radios[0]!.focus();
    press(radios[0]!, "ArrowRight");
    expect(document.activeElement).toBe(radios[1]);
    press(radios[1]!, "ArrowDown");
    press(radios[2]!, "ArrowRight");
    expect(document.activeElement).toBe(radios[0]);
    press(radios[0]!, "ArrowLeft");
    expect(document.activeElement).toBe(radios[2]);
    expect(clicked).toHaveBeenCalledTimes(4);
  });

  it("skips a disabled radio and honours Home and End", () => {
    off = installRadioKeys();
    const { radios } = group(1);
    press(radios[0]!, "ArrowRight");
    expect(document.activeElement).toBe(radios[2]);
    press(radios[2]!, "Home");
    expect(document.activeElement).toBe(radios[0]);
    press(radios[0]!, "End");
    expect(document.activeElement).toBe(radios[2]);
  });

  it("ignores keys outside a radio group", () => {
    off = installRadioKeys();
    group();
    const outside = document.getElementById("outside")!;
    const e = new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true });
    outside.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
  });

  it("moves between tabs of a tab list the same way", () => {
    off = installRadioKeys();
    document.body.innerHTML = `<div role="tablist">${[0, 1, 2].map((i) => `<button type="button" role="tab" id="t${i}"></button>`).join("")}</div>`;
    const tabs = [0, 1, 2].map((i) => document.getElementById(`t${i}`)!);
    const clicked = vi.fn();
    tabs.forEach((t) => t.addEventListener("click", () => clicked(t.id)));
    tabs[0]!.focus();
    press(tabs[0]!, "ArrowRight");
    expect(document.activeElement).toBe(tabs[1]);
    press(tabs[1]!, "End");
    expect(document.activeElement).toBe(tabs[2]);
    expect(clicked.mock.calls).toEqual([["t1"], ["t2"]]);
  });
});
