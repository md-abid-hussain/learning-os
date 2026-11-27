import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const start = vi.fn();
const dictateMock = vi.fn();
vi.mock("./lib/recorder", () => ({ recordingSupported: () => true, startRecording: (...a: unknown[]) => start(...a) }));
vi.mock("@/kernel/runtime", () => ({ trackedKernel: () => ({}), deviceOnlyNow: () => false }));
const tidyMock = vi.fn(async (_k: unknown, input: { transcript: string }) => ({ text: input.transcript, cleaned: false, trace: null }));
vi.mock("./lib/dictation", async (orig) => ({
  ...(await orig<typeof import("./lib/dictation")>()),
  dictate: (...a: unknown[]) => dictateMock(...a),
  tidyTranscript: (...a: [unknown, { transcript: string }]) => tidyMock(...a),
}));
/** A live transcript the test drives: `say` sends words to the box, `result` is what finish() gives. */
const liveCtl = { onText: (_t: string) => {}, result: { text: "", complete: true, traces: [] as unknown[] }, pieces: [] as unknown[] };
vi.mock("@/kernel/liveTranscribe", () => ({
  createLiveTranscript: (_k: unknown, onText: (t: string) => void) => {
    liveCtl.onText = onText;
    return { add: (p: unknown) => liveCtl.pieces.push(p), finish: async () => liveCtl.result, text: () => liveCtl.result.text };
  },
}));

import { useState } from "react";
import { MicButton } from "./MicButton";

/** A box with a mic, as screens use it: the mic writes into the box and never submits it. */
function Box({ initial = "", onSubmit }: { initial?: string; onSubmit: (text: string) => void }) {
  const [value, setValue] = useState(initial);
  return (
    <form onSubmit={(e) => (e.preventDefault(), onSubmit(value))}>
      <input aria-label="Question" value={value} onChange={(e) => setValue(e.target.value)} />
      <MicButton field={{ value, set: setValue }} />
    </form>
  );
}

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
    await userEvent.click(screen.getByRole("button", { name: "Stop recording" }));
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
    await userEvent.click(await screen.findByRole("button", { name: "Stop recording" }));
    expect(await screen.findByText(/kept on this device/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Speak" }));
    await userEvent.click(await screen.findByRole("button", { name: "Stop recording" }));
    expect(await screen.findByText(/did not hear any words/)).toBeTruthy();
  });

  it("starts at once when opened with voice ready, and throws a recording away when it unmounts", async () => {
    start.mockResolvedValue(recording);
    const { unmount } = render(<MicButton onText={vi.fn()} autoStart />);
    expect((await screen.findAllByText(/Listening/)).length).toBeGreaterThan(0);
    unmount();
    expect(recording.cancel).toHaveBeenCalled();
  });

  it("with a box: words appear in it while speaking, stay there on stop, and nothing is sent", async () => {
    start.mockResolvedValue(recording);
    liveCtl.result = { text: "what is a binary tree", complete: true, traces: [] };
    const onSubmit = vi.fn();
    render(<Box initial="Explain:" onSubmit={onSubmit} />);
    await userEvent.click(screen.getByRole("button", { name: "Speak" }));
    expect(start.mock.calls[0]![1]).toBeTruthy(); // asked for live pieces
    const { act } = await import("@testing-library/react");
    act(() => liveCtl.onText("what is a"));
    expect((screen.getByLabelText("Question") as HTMLInputElement).value).toBe("Explain: what is a");
    await userEvent.click(screen.getByRole("button", { name: "Stop recording" }));
    await waitFor(() => expect((screen.getByLabelText("Question") as HTMLInputElement).value).toBe("Explain: what is a binary tree"));
    expect(dictateMock).not.toHaveBeenCalled();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("with a box: when a live piece failed, transcribes the whole recording on stop instead", async () => {
    start.mockResolvedValue(recording);
    liveCtl.result = { text: "what is", complete: false, traces: [] };
    dictateMock.mockResolvedValue({ status: "done", text: "what is a heap", raw: "", cleaned: true, transcribeTrace: {}, cleanTrace: null });
    const onSubmit = vi.fn();
    render(<Box onSubmit={onSubmit} />);
    await userEvent.click(screen.getByRole("button", { name: "Speak" }));
    await userEvent.click(screen.getByRole("button", { name: "Stop recording" }));
    await waitFor(() => expect((screen.getByLabelText("Question") as HTMLInputElement).value).toBe("what is a heap"));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("a second tap while the microphone prompt is open starts nothing more, and leaving then throws the recording away", async () => {
    let grant!: (r: typeof recording) => void;
    start.mockReturnValue(new Promise((r) => (grant = r)));
    const { unmount } = render(<Box onSubmit={vi.fn()} />);
    const mic = screen.getByRole("button", { name: "Speak" });
    await userEvent.click(mic);
    await userEvent.click(mic);
    expect(start).toHaveBeenCalledTimes(1);
    unmount();
    recording.cancel.mockClear();
    grant(recording);
    await waitFor(() => expect(recording.cancel).toHaveBeenCalled());
  });
});
