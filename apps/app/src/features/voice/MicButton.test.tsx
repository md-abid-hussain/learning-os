import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const start = vi.fn();
const dictateMock = vi.fn();
vi.mock("./lib/recorder", () => ({ recordingSupported: () => true, startRecording: (...a: unknown[]) => start(...a) }));
vi.mock("./lib/dictation", async (orig) => ({ ...(await orig<typeof import("./lib/dictation")>()), dictate: (...a: unknown[]) => dictateMock(...a) }));
vi.mock("@/kernel/runtime", () => ({ trackedKernel: () => ({}) }));

import { MicButton } from "./MicButton";

const recording = { stop: vi.fn(async () => ({ mimeType: "audio/webm", base64: "AAAA", durationMs: 1200 })), cancel: vi.fn(), level: () => 0.4 };

beforeEach(() => {
  start.mockReset();
  dictateMock.mockReset();
  recording.stop.mockClear();
});

describe("MicButton", () => {
  it("records on a tap, sends on the next tap and hands the words to the screen", async () => {
    start.mockResolvedValue(recording);
    dictateMock.mockResolvedValue({ status: "done", text: "what is paging", raw: "what is paging", cleaned: true, transcribeTrace: {}, cleanTrace: null });
    const onText = vi.fn();
    render(<MicButton onText={onText} />);
    await userEvent.click(screen.getByRole("button", { name: "Speak" }));
    expect((await screen.findAllByText(/Listening/)).length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole("button", { name: "Stop and send" }));
    await waitFor(() => expect(onText).toHaveBeenCalledWith("what is paging"));
    expect(dictateMock.mock.calls[0]![1]).toMatchObject({ mimeType: "audio/webm" });
  });

  it("says plainly when the microphone is blocked, and sends nothing", async () => {
    start.mockRejectedValue(Object.assign(new Error("x"), { failure: "denied" }));
    const onText = vi.fn();
    render(<MicButton onText={onText} />);
    await userEvent.click(screen.getByRole("button", { name: "Speak" }));
    expect(await screen.findByText(/blocked/)).toBeTruthy();
    expect(onText).not.toHaveBeenCalled();
    expect(dictateMock).not.toHaveBeenCalled();
  });

  it("tells the learner the recording is kept when they are offline, and when no words were heard", async () => {
    start.mockResolvedValue(recording);
    dictateMock.mockResolvedValueOnce({ status: "queued", jobId: "j" }).mockResolvedValueOnce({ status: "empty" });
    render(<MicButton onText={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Speak" }));
    await userEvent.click(await screen.findByRole("button", { name: "Stop and send" }));
    expect(await screen.findByText(/kept on this device/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Speak" }));
    await userEvent.click(await screen.findByRole("button", { name: "Stop and send" }));
    expect(await screen.findByText(/did not hear any words/)).toBeTruthy();
  });

  it("starts at once when opened with voice ready, and throws a recording away when it unmounts", async () => {
    start.mockResolvedValue(recording);
    const { unmount } = render(<MicButton onText={vi.fn()} autoStart />);
    expect((await screen.findAllByText(/Listening/)).length).toBeGreaterThan(0);
    unmount();
    expect(recording.cancel).toHaveBeenCalled();
  });
});
