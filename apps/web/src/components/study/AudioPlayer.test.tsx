// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { AudioPlayer, SPEEDS, clock, spoken } from "./AudioPlayer";

const lines = [
  { speaker: "Teacher A", text: "First line.", startMs: 0 },
  { speaker: "Teacher B", text: "Second line.", startMs: 5000 },
  { speaker: "Teacher A", text: "Third line.", startMs: 10_000 },
];

beforeAll(() => {
  URL.createObjectURL = vi.fn(() => "blob:test");
  URL.revokeObjectURL = vi.fn();
  // jsdom has no media playback: stand in for the parts the player drives.
  HTMLMediaElement.prototype.play = vi.fn(function (this: HTMLMediaElement) {
    this.dispatchEvent(new Event("play"));
    return Promise.resolve();
  });
  HTMLMediaElement.prototype.pause = vi.fn(function (this: HTMLMediaElement) {
    this.dispatchEvent(new Event("pause"));
  });
  Object.defineProperty(HTMLMediaElement.prototype, "paused", { configurable: true, get: () => !(HTMLMediaElement.prototype.play as ReturnType<typeof vi.fn>).mock.calls.length || (HTMLMediaElement.prototype.pause as ReturnType<typeof vi.fn>).mock.calls.length >= (HTMLMediaElement.prototype.play as ReturnType<typeof vi.fn>).mock.calls.length });
});
afterEach(cleanup);

const renderPlayer = () => render(<AudioPlayer file={new Uint8Array([1, 2, 3])} title="Linear equations: a narrated lesson" lines={lines} durationMs={15_000} />);

describe("telling time", () => {
  it("writes clock times and spoken times", () => {
    expect(clock(0)).toBe("0:00");
    expect(clock(192_000)).toBe("3:12");
    expect(clock(3_723_000)).toBe("1:02:03");
    expect(spoken(192_000)).toBe("3 minutes 12 seconds");
    expect(spoken(60_000)).toBe("1 minute");
    expect(spoken(1000)).toBe("1 second");
  });
});

describe("the player", () => {
  it("does not start by itself, names Play for what it does, and has a keyboard scrubber that reads out time", () => {
    renderPlayer();
    const play = screen.getByRole("button", { name: "Play" });
    expect(play.getAttribute("aria-pressed")).toBe("false");
    const scrubber = screen.getByRole("slider", { name: /Position in Linear equations/ });
    expect(scrubber.getAttribute("aria-valuetext")).toBe("0 seconds of 15 seconds");
    expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled();
  });

  it("plays and pauses, with the button's name and pressed state following", async () => {
    renderPlayer();
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    const pause = await screen.findByRole("button", { name: "Pause" });
    expect(pause.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(pause);
    expect((await screen.findByRole("button", { name: "Play" })).getAttribute("aria-pressed")).toBe("false");
  });

  it("cycles through the speeds and names each one", () => {
    renderPlayer();
    const seen: string[] = [];
    for (let i = 0; i < SPEEDS.length; i++) {
      seen.push(screen.getByRole("button", { name: /^Speed / }).getAttribute("aria-label")!);
      fireEvent.click(screen.getByRole("button", { name: /^Speed / }));
    }
    expect(seen).toEqual(["Speed 1 time", "Speed 1.25 times", "Speed 1.5 times", "Speed 2 times", "Speed 0.75 times"]);
  });

  it("shows every line with its speaker, can hide and show the transcript, and jumps to a line when it is pressed", () => {
    renderPlayer();
    expect(screen.getByText(/Teacher B · 0:05/)).toBeTruthy();
    const audio = document.querySelector("audio")!;
    fireEvent.click(screen.getByRole("button", { name: /Third line/ }));
    expect(audio.currentTime).toBe(10);
    fireEvent.click(screen.getByRole("button", { name: "Hide transcript" }));
    expect(document.getElementById("transcript-lines")!.hasAttribute("hidden")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Show transcript" }));
    expect(document.getElementById("transcript-lines")!.hasAttribute("hidden")).toBe(false);
  });

  it("goes back fifteen seconds but never before the start", () => {
    renderPlayer();
    const audio = document.querySelector("audio")!;
    fireEvent.click(screen.getByRole("button", { name: /Third line/ }));
    fireEvent.click(screen.getByRole("button", { name: "Back 15 seconds" }));
    expect(audio.currentTime).toBe(0);
  });

  it("says so when the audio will not load", () => {
    renderPlayer();
    fireEvent.error(document.querySelector("audio")!);
    expect(screen.getByRole("alert").textContent).toBe("This lesson didn't load. Try again.");
    expect((screen.getByRole("button", { name: "Play" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
