import { createKernel, memoryQueue, type Env, type GenerateRequest } from "@learning-os/kernel";
import { describe, expect, it } from "vitest";
import { createFakeAdapter, testEnv } from "../../../../packages/kernel/src/testing";
import { acceptableCleanup, baseMime, cleanupTask, dictate, finishTranscript, insertDictated, plainText, tidyTranscript, transcribeTask, vocabularyOf } from "./dictation";

const audio = { mimeType: "audio/webm" as const, base64: "GkXfo59ChoEBQveBAULygQRC", durationMs: 4200 };
const RAW = "so um preload is basically how stretched the the ventricle is before it squeezes";
const CLEAN = "Preload is how stretched the ventricle is before it contracts.";
const options = { vocabulary: ["Preload", "Afterload"], language: "en" };

/** Answers a transcription (the request carries audio) with `RAW` and a clean-up with `clean`. */
function setup(env: Partial<Env> = {}, clean: string | Error = CLEAN) {
  const adapter = createFakeAdapter((req: GenerateRequest) => {
    if (req.parts.some((p) => p.type === "file")) return { text: RAW, source: "cloud" as const };
    if (clean instanceof Error) return clean;
    return { text: clean, source: req.mode === "ONLY_IN_CLOUD" ? ("cloud" as const) : ("device" as const) };
  });
  const queue = memoryQueue();
  const kernel = createKernel({ adapter, env: () => testEnv(env), queue, limits: { buckets: false, retry: false } });
  return { adapter, kernel, queue };
}

describe("the tasks", () => {
  it("sends the recording as an audio part of a cloud-only transcribe task that waits offline", () => {
    const task = transcribeTask(audio);
    expect(task.kind).toBe("transcribe");
    expect(task.parts).toContainEqual({ type: "file", mimeType: "audio/webm", base64: audio.base64 });
    expect(task.queueIfOffline).toBe(true);
  });

  it("sends the pack's words and the transcript to the clean-up as delimited data, and never waits", () => {
    const task = cleanupTask({ transcript: RAW, ...options });
    expect(task.kind).toBe("cleanup");
    const text = task.parts.map((p) => (p.type === "text" ? p.text : "")).join("\n");
    expect(text).toContain("TRANSCRIPT");
    expect(text).toContain("Preload, Afterload");
    expect(task.queueIfOffline).toBe(false);
    expect(cleanupTask({ transcript: RAW, ...options, language: "fr" }).needs).toEqual(["non-english"]);
  });

  it("keeps only plain words, and the base audio type", () => {
    expect(plainText('Transcript: "Hello there."')).toBe("Hello there.");
    expect(plainText("```\nHello\n```")).toBe("Hello");
    expect(baseMime("audio/webm;codecs=opus")).toBe("audio/webm");
    expect(baseMime("video/mp4")).toBe("audio/webm");
    expect(vocabularyOf([" Preload ", "Preload", "", "After  load"])).toEqual(["Preload", "After load"]);
  });
});

describe("dictate through the Kernel", () => {
  it("transcribes in the cloud, then tidies on the device, and both steps have a trace", async () => {
    const { kernel, adapter } = setup();
    const out = await dictate(kernel, audio, options);
    expect(out).toMatchObject({ status: "done", raw: RAW, text: CLEAN, cleaned: true });
    if (out.status !== "done") throw new Error("expected done");
    expect(out.transcribeTrace).toMatchObject({ kind: "transcribe", target: "cloud" });
    expect(out.cleanTrace).toMatchObject({ kind: "cleanup", target: "device" });
    expect(adapter.calls).toHaveLength(2);
    expect(adapter.calls[0]!.mode).toBe("ONLY_IN_CLOUD");
    expect(adapter.calls[1]!.mode).not.toBe("ONLY_IN_CLOUD");
    // the audio goes to the transcription only, never to the clean-up
    expect(adapter.calls[1]!.parts.some((p) => p.type === "file")).toBe(false);
  });

  it("tidies in the cloud when the device has no model, and the trace says so", async () => {
    const { kernel } = setup({ device: "unavailable" });
    const out = await dictate(kernel, audio, options);
    if (out.status !== "done") throw new Error("expected done");
    expect(out.cleaned).toBe(true);
    expect(out.cleanTrace?.target).toBe("cloud");
  });

  it("keeps the words as spoken when the tidy fails or is unusable", async () => {
    const failing = setup({}, new Error("model crashed"));
    expect(await dictate(failing.kernel, audio, options)).toMatchObject({ status: "done", text: RAW, cleaned: false, cleanTrace: null });
    const inventive = setup({}, `${CLEAN} ${"It also governs everything about the heart, which the speaker never said. ".repeat(4)}`);
    expect(await dictate(inventive.kernel, audio, options)).toMatchObject({ status: "done", text: RAW, cleaned: false });
  });

  it("queues the recording offline instead of losing it, and sends nothing", async () => {
    const { kernel, adapter, queue } = setup({ online: false });
    const out = await dictate(kernel, audio, options);
    expect(out.status).toBe("queued");
    expect(adapter.calls).toHaveLength(0);
    const jobs = await queue.all();
    expect(jobs).toHaveLength(1);
    expect(jobs[0]!.task.kind).toBe("transcribe");
    expect(jobs[0]!.task.parts.some((p) => p.type === "file" && p.base64 === audio.base64)).toBe(true);
  });

  it("sends nothing when the allowance is used up or the workspace keeps input on the device", async () => {
    for (const env of [{ cloudBudgetExhausted: true }, { policyDeviceOnly: true }] as Partial<Env>[]) {
      const { kernel, adapter } = setup(env);
      await expect(dictate(kernel, audio, options)).rejects.toMatchObject({ name: "KernelError" });
      expect(adapter.calls).toHaveLength(0);
    }
  });

  it("reports a recording with no words", async () => {
    const adapter = createFakeAdapter(() => ({ text: "  ", source: "cloud" }));
    const kernel = createKernel({ adapter, env: () => testEnv(), limits: { buckets: false, retry: false } });
    expect(await dictate(kernel, audio, options)).toEqual({ status: "empty" });
  });

  it("finishes a transcript that arrived later from the queue", async () => {
    const { kernel } = setup();
    const trace = { kind: "transcribe", target: "cloud" } as never;
    expect(await finishTranscript(kernel, RAW, trace, options)).toMatchObject({ status: "done", text: CLEAN, cleaned: true });
  });
});

describe("the tidy guard", () => {
  it.each([
    ["a shorter tidy (fillers dropped)", RAW, CLEAN, true],
    ["an empty answer", RAW, "", false],
    ["a much longer answer", "short words here", "x".repeat(200), false],
    ["almost nothing left", RAW, "ok", false],
  ])("%s", (_n, raw, clean, ok) => expect(acceptableCleanup(raw, clean)).toBe(ok));

  it("says nothing for an empty transcript", async () => {
    const { kernel } = setup();
    expect(await tidyTranscript(kernel, { transcript: "  ", ...options })).toEqual({ text: "", cleaned: false, trace: null });
  });
});

describe("inserting dictated words", () => {
  it.each([
    ["", "Hello.", "Hello."],
    ["I think", "preload is stretch.", "I think preload is stretch."],
    ["Line one\n", "Next.", "Line one\nNext."],
    ["Kept", "   ", "Kept"],
  ])("%j + %j", (existing, add, out) => expect(insertDictated(existing, add)).toBe(out));
});
