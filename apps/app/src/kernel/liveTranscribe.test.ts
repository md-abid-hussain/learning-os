import { createKernel, type GenerateRequest, type Trace } from "@learning-os/kernel";
import { createFakeAdapter, testEnv } from "@learning-os/kernel/testing";
import { describe, expect, it } from "vitest";
import { createLiveTranscript, joinPieces, liveTranscribeTask, pieceText } from "./liveTranscribe";

const piece = (n: number) => ({ mimeType: "audio/webm" as const, base64: `PIECE${n}` });
const deferred = () => {
  let resolve!: (text: string) => void;
  const promise = new Promise<string>((r) => (resolve = r));
  return { promise, resolve };
};

function setup(reply: (n: number) => Promise<string> | string | Error, env = {}) {
  const calls: GenerateRequest[] = [];
  const traces: Trace[] = [];
  const adapter = createFakeAdapter(async (req: GenerateRequest) => {
    calls.push(req);
    const file = req.parts.find((p) => p.type === "file") as { base64: string };
    const out = await reply(Number(file.base64.replace("PIECE", "")));
    if (out instanceof Error) throw out;
    return { text: out, source: "cloud" as const };
  });
  const kernel = createKernel({ adapter, env: () => testEnv(env), limits: { buckets: false, retry: false }, onTrace: (t) => traces.push(t) });
  return { kernel, calls, traces };
}

describe("the live.transcribe task", () => {
  it("is a cloud-only, never-queued, traced task with the audio as a file part", () => {
    const task = liveTranscribeTask(piece(1));
    expect(task.kind).toBe("live.transcribe");
    expect(task.queueIfOffline).toBe(false);
    expect(task.thinking).toBe("low");
    expect(task.parts).toContainEqual({ type: "file", mimeType: "audio/webm", base64: "PIECE1" });
  });
  it("runs in the cloud and leaves a trace", async () => {
    const { kernel, calls, traces } = setup(() => "hello");
    const live = createLiveTranscript(kernel, () => {});
    live.add(piece(1));
    await live.finish();
    expect(calls[0]!.mode).toBe("ONLY_IN_CLOUD");
    expect(traces[0]).toMatchObject({ kind: "live.transcribe", target: "cloud" });
  });
});

describe("a live transcript", () => {
  it("shows words in order as pieces come back, even when a later piece finishes first", async () => {
    const one = deferred();
    const two = deferred();
    const { kernel } = setup((n) => (n === 1 ? one.promise : two.promise));
    const seen: string[] = [];
    const live = createLiveTranscript(kernel, (t) => seen.push(t));
    live.add(piece(1));
    live.add(piece(2));
    two.resolve("is a type of");
    await new Promise((r) => setTimeout(r, 0));
    expect(seen).toEqual([]); // piece 2 waits for piece 1
    one.resolve("A tree");
    const done = await live.finish();
    expect(seen.at(-1)).toBe("A tree is a type of");
    expect(done).toMatchObject({ text: "A tree is a type of", complete: true });
  });
  it("says it is incomplete when a piece fails, keeping the words it has", async () => {
    const { kernel } = setup((n) => (n === 2 ? new Error("500") : `word${n}`));
    const live = createLiveTranscript(kernel, () => {});
    [1, 2, 3].forEach((n) => live.add(piece(n)));
    expect(await live.finish()).toMatchObject({ text: "word1 word3", complete: false });
  });
  it("is incomplete (nothing sent) in a device-only workspace", async () => {
    const { kernel, calls } = setup(() => "x", { policyDeviceOnly: true });
    const live = createLiveTranscript(kernel, () => {});
    live.add(piece(1));
    expect(await live.finish()).toMatchObject({ text: "", complete: false });
    expect(calls).toHaveLength(0);
  });
});

describe("text helpers", () => {
  it("cleans a piece and joins pieces", () => {
    expect(pieceText('```\nTranscript: "so the  root"\n```')).toBe("so the root");
    expect(joinPieces(["one", null, "two ,", undefined, "three"])).toBe("one two,");
  });
});
