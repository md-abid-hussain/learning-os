import { describe, expect, it } from "vitest";
import { createKernel, KernelError } from "./kernel";
import { createFakeAdapter, testEnv } from "./testing";
import { TASK_PROFILES } from "./policy";

const speakTask = { kind: "speak" as const, parts: [{ type: "text" as const, text: "Hello there." }], speech: { voices: [{ voice: "Kore" }] } };

describe("speak (text to speech)", () => {
  it("is cloud only and goes to the tts model class", () => {
    expect(TASK_PROFILES.speak.start).toBe("cloud");
    const kernel = createKernel({ adapter: createFakeAdapter(() => ""), env: () => testEnv() });
    expect(kernel.plan(speakTask)).toMatchObject({ action: "run", target: "cloud", mode: "ONLY_IN_CLOUD", modelClass: "tts" });
  });

  it("hands the voices to the adapter and returns the audio it made", async () => {
    const adapter = createFakeAdapter(() => ({ audio: { mimeType: "audio/l16;rate=24000", base64: "AAAA" } }));
    const kernel = createKernel({ adapter, env: () => testEnv() });
    const result = await kernel.run(speakTask);
    expect(result.status).toBe("done");
    if (result.status !== "done") return;
    expect(result.audio).toEqual({ mimeType: "audio/l16;rate=24000", base64: "AAAA" });
    expect(adapter.calls[0]).toMatchObject({ modelClass: "tts", speech: { voices: [{ voice: "Kore" }] } });
    expect(result.trace.needs).toContain("speech");
  });

  it("waits offline, and never runs under a device-only workspace policy", async () => {
    const offline = createKernel({ adapter: createFakeAdapter(() => ""), env: () => testEnv({ online: false }) });
    expect(offline.plan(speakTask)).toMatchObject({ action: "queue" });
    const policy = createKernel({ adapter: createFakeAdapter(() => ""), env: () => testEnv({ policyDeviceOnly: true }) });
    await expect(policy.run(speakTask)).rejects.toBeInstanceOf(KernelError);
    expect(policy.plan(speakTask)).toMatchObject({ action: "reject", code: "NEEDS_CLOUD_BUT_DEVICE_ONLY" });
  });

  it("writes an audio script on the device when it is ready, and in the cloud when the section is long", () => {
    const kernel = createKernel({ adapter: createFakeAdapter(() => ""), env: () => testEnv() });
    const short = { kind: "audio.script" as const, parts: [{ type: "text" as const, text: "short" }] };
    expect(kernel.plan(short)).toMatchObject({ target: "device" });
    expect(kernel.plan({ ...short, needs: ["long-output"] })).toMatchObject({ target: "cloud" });
  });
});
