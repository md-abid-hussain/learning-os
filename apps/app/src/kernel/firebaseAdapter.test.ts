import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: { ai: unknown; params: any }[] = [];
let streamChunks: any[] = [];
let finalResponse: any = {};
let lastRequest: any;
let rejectGreedy = false;
let active = 0;
let peak = 0;
let rejectThinking = false;
let thinkingRejections = 0;

vi.mock("firebase/ai", () => ({
  InferenceMode: { PREFER_ON_DEVICE: "PREFER_ON_DEVICE", ONLY_ON_DEVICE: "ONLY_ON_DEVICE", PREFER_IN_CLOUD: "PREFER_IN_CLOUD", ONLY_IN_CLOUD: "ONLY_IN_CLOUD" },
  InferenceSource: { ON_DEVICE: "on_device", IN_CLOUD: "in_cloud" },
  Schema: class Schema {},
  ThinkingLevel: { MINIMAL: "MINIMAL", LOW: "LOW", MEDIUM: "MEDIUM", HIGH: "HIGH" },
  getGenerativeModel: (ai: unknown, params: any) => {
    calls.push({ ai, params });
    return {
      generateContentStream: async (request: unknown) => {
        if (rejectThinking && (params as any).inCloudParams?.generationConfig?.thinkingConfig) {
          thinkingRejections++;
          throw new Error("AI: Error fetching: [400 ] Thinking level LOW is not supported for this model. (AI/fetch-error)");
        }
        if (rejectGreedy && (params as any).onDeviceParams?.createOptions?.samplingMode) throw new Error("samplingMode is not supported");
        lastRequest = request;
        return {
          stream: (async function* () {
            active++;
            peak = Math.max(peak, active);
            await new Promise((r) => setTimeout(r, 2));
            for (const chunk of streamChunks) yield chunk;
            active--;
          })(),
          response: Promise.resolve(finalResponse),
        };
      },
      generateContent: async (request: unknown) => {
        lastRequest = request;
        return { response: finalResponse };
      },
      initializeDeviceModel: async () => {},
    };
  },
}));

import { createFirebaseAdapter, DEFAULT_MODELS, modelRoute } from "./firebaseAdapter";

const chunk = (parts: any[], usageMetadata?: any) => ({
  candidates: [{ content: { parts } }],
  usageMetadata,
  // Like the SDK, text() returns only the text parts: code the model wrote is not part of the answer.
  text: () => parts.map((p) => p.text ?? "").join(""),
});
const defaultAi = { name: "default" } as any;
const creditsAi = { name: "credits" } as any;
const cloudReq = (over: Record<string, unknown> = {}) => ({ mode: "ONLY_IN_CLOUD" as const, modelClass: "cloudSmart" as const, parts: [{ type: "text" as const, text: "Hi" }], ...over });

beforeEach(() => {
  calls.length = 0;
  rejectGreedy = false;
  rejectThinking = false;
  thinkingRejections = 0;
  streamChunks = [chunk([{ text: "Hello" }], undefined), chunk([{ text: " world" }], { promptTokenCount: 11, candidatesTokenCount: 4, totalTokenCount: 15, thoughtsTokenCount: 2 })];
  finalResponse = { candidates: [{ content: { parts: [{ text: "Hello world" }] } }], functionCalls: () => undefined, text: () => "Hello world", usageMetadata: undefined };
});

describe("token usage on a streamed call", () => {
  it("reads usage from the last chunk, because the aggregated response of a stream does not carry it", async () => {
    const adapter = createFirebaseAdapter(defaultAi, () => DEFAULT_MODELS);
    const chunks: string[] = [];
    const result = await adapter.generate(cloudReq(), (c) => chunks.push(c));
    expect(result).toMatchObject({ text: "Hello world", source: "cloud", inTokens: 11, outTokens: 4, totalTokens: 15, thoughtTokens: 2 });
    expect(chunks.join("")).toBe("Hello world");
  });

  it("leaves counts undefined when the SDK gives none, so the Kernel can label its estimate", async () => {
    streamChunks = [chunk([{ text: "x" }])];
    const result = await createFirebaseAdapter(defaultAi, () => DEFAULT_MODELS).generate(cloudReq());
    expect(result.inTokens).toBeUndefined();
    expect(result.outTokens).toBeUndefined();
  });
});

describe("cloud-only features", () => {
  it("sends tools, the system instruction and the whole conversation, and maps what comes back", async () => {
    streamChunks = [chunk([{ type: "functionCall", functionCall: { name: "lookup", args: { q: "x" }, id: "c1" } }], { promptTokenCount: 5, candidatesTokenCount: 1, totalTokenCount: 6 })];
    finalResponse = {
      candidates: [
        {
          content: { parts: [{ type: "functionCall", functionCall: { name: "lookup", args: { q: "x" }, id: "c1" } }] },
          groundingMetadata: { groundingChunks: [{ web: { uri: "https://example.org", title: "Example" } }, { web: {} }, {}] },
        },
      ],
      functionCalls: () => [{ name: "lookup", args: { q: "x" }, id: "c1" }],
      text: () => "",
    };
    const adapter = createFirebaseAdapter(defaultAi, () => DEFAULT_MODELS);
    const result = await adapter.generate(
      cloudReq({
        modelClass: "cloudTools",
        system: "Be brief.",
        history: [{ role: "user", parts: [{ type: "text", text: "Q" }] }, { role: "model", parts: [{ type: "functionCall", name: "lookup", args: {}, id: "c0" }] }],
        parts: [{ type: "functionResponse", name: "lookup", response: { r: 1 }, id: "c0" }],
        functions: [{ name: "lookup", description: "Look up", parameters: { type: "object", properties: { q: { type: "string" } } } }],
        codeExecution: true,
        searchGrounding: true,
      }),
    );
    const params = calls[0]!.params;
    expect(params.mode).toBe("ONLY_IN_CLOUD");
    expect(params.inCloudParams).toMatchObject({ model: "gemini-4-hydrogen", systemInstruction: "Be brief." });
    expect(params.inCloudParams.tools).toEqual([
      { functionDeclarations: [{ name: "lookup", description: "Look up", parametersJsonSchema: { type: "object", properties: { q: { type: "string" } } } }] },
      { codeExecution: {} },
      { googleSearch: {} },
    ]);
    expect(lastRequest.contents.map((c: any) => c.role)).toEqual(["user", "model", "user"]);
    expect(lastRequest.contents[1].parts[0]).toMatchObject({ type: "functionCall", functionCall: { name: "lookup", id: "c0" } });
    expect(lastRequest.contents[2].parts[0]).toMatchObject({ type: "functionResponse", functionResponse: { name: "lookup", response: { r: 1 }, id: "c0" } });
    expect(result).toMatchObject({
      text: "",
      functionCalls: [{ name: "lookup", args: { q: "x" }, id: "c1" }],
      groundingSources: [{ uri: "https://example.org", title: "Example" }],
      inTokens: 5,
    });
  });

  it("maps search grounding supports onto the sources it keeps, even when an earlier chunk had no address", async () => {
    streamChunks = [chunk([{ type: "text", text: "Answer." }])];
    finalResponse = {
      candidates: [
        {
          content: { parts: [{ text: "Answer." }] },
          groundingMetadata: {
            groundingChunks: [{}, { web: { uri: "https://example.org/a", title: "A" } }, { web: { uri: "https://example.org/b" } }],
            groundingSupports: [
              { segment: { endIndex: 7 }, groundingChunkIndices: [1, 2] },
              { segment: { endIndex: 3 }, groundingChunkIndices: [0] },
              { groundingChunkIndices: [1] },
            ],
            searchEntryPoint: { renderedContent: "<div class=\"container\">Search Google</div>" },
          },
        },
      ],
      functionCalls: () => [],
      text: () => "Answer.",
    };
    const adapter = createFirebaseAdapter(defaultAi, () => DEFAULT_MODELS);
    const result = await adapter.generate(cloudReq({ searchGrounding: true }));
    expect(result.groundingSources).toEqual([{ uri: "https://example.org/a", title: "A" }, { uri: "https://example.org/b" }]);
    expect(result.groundingSupports).toEqual([{ end: 7, sources: [0, 1] }]);
    // Google's Search suggestions come back untouched, to be shown beside the answer.
    expect(result.searchEntryPoint).toBe('<div class="container">Search Google</div>');
  });

  it("returns the sandbox's code runs, paired with their code, next to the answer text", async () => {
    const parts = [
      { text: "Computing." },
      { executableCode: { language: "PYTHON", code: "print(4*3)" } },
      { codeExecutionResult: { outcome: "OUTCOME_OK", output: "12\n" } },
      { executableCode: { code: "1/0" } },
      { codeExecutionResult: { outcome: "OUTCOME_FAILED", output: "ZeroDivisionError" } },
      { text: '{"value": 12}' },
    ];
    streamChunks = [chunk(parts)];
    finalResponse = { candidates: [{ content: { parts } }], functionCalls: () => undefined, text: () => "unused" };
    const result = await createFirebaseAdapter(defaultAi, () => DEFAULT_MODELS).generate(cloudReq({ codeExecution: true }));
    expect(result.text).toBe('Computing.{"value": 12}');
    expect(result.codeExecutions).toEqual([
      { code: "print(4*3)", output: "12\n", outcome: "ok" },
      { code: "1/0", output: "ZeroDivisionError", outcome: "error" },
    ]);
  });

  it("sends standard JSON Schema as parametersJsonSchema and never as the narrower parameters field", async () => {
    const schema = { type: "object", properties: { q: { anyOf: [{ type: "string" }, { type: "null" }] } }, additionalProperties: false };
    await createFirebaseAdapter(defaultAi, () => DEFAULT_MODELS).generate(cloudReq({ functions: [{ name: "f", description: "d", parameters: schema }] }));
    const declaration = calls[0]!.params.inCloudParams.tools[0].functionDeclarations[0];
    expect(declaration.parametersJsonSchema).toEqual(schema);
    expect(declaration).not.toHaveProperty("parameters");
  });

  it("reads the thought signature from the call's part, and sends it back on the same part", async () => {
    const parts = [
      { functionCall: { name: "a", args: { n: 1 } }, thoughtSignature: "SIG" },
      { functionCall: { name: "b", args: {}, id: "x" } },
    ];
    streamChunks = [chunk(parts)];
    finalResponse = { candidates: [{ content: { parts } }], functionCalls: () => parts.map((p) => p.functionCall), text: () => "" };
    const adapter = createFirebaseAdapter(defaultAi, () => DEFAULT_MODELS);
    const result = await adapter.generate(cloudReq({ functions: [{ name: "a", description: "d", parameters: {} }] }));
    expect(result.functionCalls).toEqual([
      { name: "a", args: { n: 1 }, thoughtSignature: "SIG" },
      { name: "b", args: {}, id: "x" },
    ]);
    await adapter.generate(
      cloudReq({
        functions: [{ name: "a", description: "d", parameters: {} }],
        history: [
          { role: "user", parts: [{ type: "text", text: "Q" }] },
          { role: "model", parts: result.functionCalls!.map((c) => ({ type: "functionCall" as const, ...c })) },
        ],
        parts: [{ type: "functionResponse", name: "a", response: { ok: true } }],
      }),
    );
    const sent = lastRequest.contents[1].parts;
    expect(sent[0]).toEqual({ type: "functionCall", functionCall: { name: "a", args: { n: 1 } }, thoughtSignature: "SIG" });
    expect(sent[1]).toEqual({ type: "functionCall", functionCall: { name: "b", args: {}, id: "x" } });
  });

  it("refuses to drop tools or history from a request that could run on the device", async () => {
    const adapter = createFirebaseAdapter(defaultAi, () => DEFAULT_MODELS);
    for (const over of [{ codeExecution: true }, { searchGrounding: true }, { urlContext: true }, { functions: [{ name: "f", description: "d", parameters: {} }] }, { history: [{ role: "user", parts: [] }] }]) {
      await expect(adapter.generate(cloudReq({ mode: "PREFER_ON_DEVICE", ...over }))).rejects.toThrow(/ONLY_IN_CLOUD/);
    }
    expect(calls).toHaveLength(0);
  });

  it("maps a plain JSON schema to responseJsonSchema", async () => {
    await createFirebaseAdapter(defaultAi, () => DEFAULT_MODELS).generate(cloudReq({ schema: { type: "object", properties: {} } }));
    expect(calls[0]!.params.inCloudParams.generationConfig).toMatchObject({ responseMimeType: "application/json", responseJsonSchema: { type: "object" } });
    expect(calls[0]!.params.inCloudParams.generationConfig.responseSchema).toBeUndefined();
  });
});

describe("hybrid requests keep their old shape", () => {
  it("puts the system text in the prompt and sends no tools", async () => {
    await createFirebaseAdapter(defaultAi, () => DEFAULT_MODELS).generate({ mode: "PREFER_ON_DEVICE", modelClass: "device", system: "Sys", parts: [{ type: "text", text: "Hi" }] });
    expect(lastRequest).toEqual([{ type: "text", text: "Sys" }, { type: "text", text: "Hi" }]);
    expect(calls[0]!.params.inCloudParams.tools).toBeUndefined();
    expect(calls[0]!.params.inCloudParams.systemInstruction).toBeUndefined();
  });

  it("maps PDF files to inline data", async () => {
    await createFirebaseAdapter(defaultAi, () => DEFAULT_MODELS).generate(cloudReq({ parts: [{ type: "file", mimeType: "application/pdf", base64: "QQ==" }] }));
    expect(lastRequest.contents[0].parts[0]).toEqual({ type: "inlineData", inlineData: { mimeType: "application/pdf", data: "QQ==" } });
  });
});

describe("the deep model and the credits project", () => {
  it("uses the credits project's AI instance and model for cloudDeep when it exists", async () => {
    const adapter = createFirebaseAdapter(defaultAi, () => DEFAULT_MODELS, { creditsAi });
    await adapter.generate(cloudReq({ modelClass: "cloudDeep" }));
    await adapter.generate(cloudReq({ modelClass: "cloudSmart" }));
    expect(calls[0]).toMatchObject({ ai: creditsAi, params: { inCloudParams: { model: "gemini-4-argon" } } });
    expect(calls[1]).toMatchObject({ ai: defaultAi, params: { inCloudParams: { model: "gemini-4-hydrogen" } } });
    expect(adapter.routes().cloudDeep).toEqual({ project: "credits", model: "gemini-4-argon" });
  });

  it("falls back to the smart model on the default project, and says so, when there is no credits project", async () => {
    const adapter = createFirebaseAdapter(defaultAi, () => DEFAULT_MODELS);
    await adapter.generate(cloudReq({ modelClass: "cloudDeep" }));
    expect(calls[0]).toMatchObject({ ai: defaultAi, params: { inCloudParams: { model: "gemini-4-hydrogen" } } });
    expect(adapter.routes().cloudDeep).toEqual({ project: "default", model: "gemini-4-hydrogen", fallbackFrom: "cloudDeep" });
    expect(modelRoute("cloudFast", DEFAULT_MODELS, true)).toEqual({ project: "default", model: "gemini-3.5-flash-lite" });
  });

  it("with route-all on (development), sends every cloud class to the credits project, with the same model names", async () => {
    const adapter = createFirebaseAdapter(defaultAi, () => DEFAULT_MODELS, { creditsAi, routeAllToCredits: true });
    for (const modelClass of ["cloudFast", "cloudSmart", "cloudTools", "cloudDeep"] as const) await adapter.generate(cloudReq({ modelClass }));
    // Smart and tools share a model name, so they share one instance: three builds, all on the credits project.
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((c: { ai: unknown }) => c.ai === creditsAi)).toBe(true);
    expect(Object.values(adapter.routes()).every((r) => r.project === "credits")).toBe(true);
    expect(adapter.routes().cloudSmart.model).toBe(DEFAULT_MODELS.cloudSmart);
    expect(adapter.routes().tts.model).toBe(DEFAULT_MODELS.tts);
  });

  it("route-all does nothing without a credits project, and is off by default", () => {
    expect(modelRoute("cloudSmart", DEFAULT_MODELS, false, true)).toEqual({ project: "default", model: DEFAULT_MODELS.cloudSmart });
    expect(modelRoute("cloudSmart", DEFAULT_MODELS, true)).toEqual({ project: "default", model: DEFAULT_MODELS.cloudSmart });
    expect(createFirebaseAdapter(defaultAi, () => DEFAULT_MODELS, { creditsAi }).routes().cloudFast.project).toBe("default");
  });

  it("keeps the paid model name configurable", () => {
    expect(modelRoute("cloudDeep", { ...DEFAULT_MODELS, cloudDeep: "other-model" }, true).model).toBe("other-model");
    expect(modelRoute("cloudDeep", { ...DEFAULT_MODELS, cloudDeep: undefined }, true).fallbackFrom).toBe("cloudDeep");
  });
});

describe("model instance reuse", () => {
  const hybridReq = (over: Record<string, unknown> = {}) => ({ mode: "PREFER_ON_DEVICE" as const, modelClass: "device" as const, parts: [{ type: "text" as const, text: "Hi" }], ...over });

  it("creates one instance per configuration and reuses it", async () => {
    const adapter = createFirebaseAdapter(defaultAi, () => DEFAULT_MODELS);
    await adapter.generate(hybridReq());
    await adapter.generate(hybridReq({ parts: [{ type: "text", text: "A different prompt" }] }));
    await adapter.generate(hybridReq({ system: "A different system text" }));
    expect(calls).toHaveLength(1);
  });

  it("creates a new instance when the configuration differs", async () => {
    const adapter = createFirebaseAdapter(defaultAi, () => DEFAULT_MODELS);
    await adapter.generate(hybridReq());
    await adapter.generate(hybridReq({ schema: { type: "object" } }));
    await adapter.generate(hybridReq({ schema: { type: "object", required: ["a"] } }));
    await adapter.generate(hybridReq({ parts: [{ type: "image", mimeType: "image/png", base64: "AAAA" }] }));
    await adapter.generate(hybridReq({ mode: "ONLY_ON_DEVICE" }));
    await adapter.generate(hybridReq({ maxOutputTokens: 8 }));
    expect(calls).toHaveLength(6);
    await adapter.generate(hybridReq({ schema: { type: "object" } }));
    expect(calls).toHaveLength(6);
  });

  it("separates cloud-only requests by system text, because it is part of the model's configuration", async () => {
    const adapter = createFirebaseAdapter(defaultAi, () => DEFAULT_MODELS);
    await adapter.generate(cloudReq({ system: "One" }));
    await adapter.generate(cloudReq({ system: "Two" }));
    await adapter.generate(cloudReq({ system: "One" }));
    expect(calls).toHaveLength(2);
  });

  it("follows a model name change from Remote Config", async () => {
    let names = DEFAULT_MODELS;
    const adapter = createFirebaseAdapter(defaultAi, () => names);
    await adapter.generate(cloudReq());
    names = { ...DEFAULT_MODELS, cloudSmart: "gemini-other" };
    await adapter.generate(cloudReq());
    expect(calls).toHaveLength(2);
  });

  it("runs on-device requests on one instance one at a time, so they cannot destroy each other's session", async () => {
    const adapter = createFirebaseAdapter(defaultAi, () => DEFAULT_MODELS);
    active = 0;
    peak = 0;
    await Promise.all([adapter.generate(hybridReq()), adapter.generate(hybridReq()), adapter.generate(hybridReq())]);
    expect(peak).toBe(1);
  });

  it("does not let an aborted request block the ones behind it", async () => {
    const adapter = createFirebaseAdapter(defaultAi, () => DEFAULT_MODELS);
    const controller = new AbortController();
    controller.abort();
    await expect(adapter.generate(hybridReq({ signal: controller.signal }))).rejects.toThrow();
    await expect(adapter.generate(hybridReq())).resolves.toMatchObject({ text: "Hello world" });
  });
});

describe("sampling mode", () => {
  const dev = (over: Record<string, unknown> = {}) => ({ mode: "PREFER_ON_DEVICE" as const, modelClass: "device" as const, parts: [{ type: "text" as const, text: "Hi" }], ...over });
  const createOptions = (i: number) => calls[i]!.params.onDeviceParams.createOptions;

  it("passes samplingMode to the on-device create options only when most predictable is asked for", async () => {
    const adapter = createFirebaseAdapter(defaultAi, () => DEFAULT_MODELS);
    await adapter.generate(dev({ sampling: "most-predictable" }));
    await adapter.generate(dev({ sampling: "balanced" }));
    expect(createOptions(0).samplingMode).toBe("most-predictable");
    expect(createOptions(1).samplingMode).toBeUndefined();
    expect(createOptions(0).expectedOutputs).toBeDefined();
  });

  it("is part of the cache key for on-device runs, and not for cloud-only runs", async () => {
    const adapter = createFirebaseAdapter(defaultAi, () => DEFAULT_MODELS);
    await adapter.generate(dev({ sampling: "most-predictable" }));
    await adapter.generate(dev({ sampling: "balanced" }));
    await adapter.generate(dev({ sampling: "most-predictable" }));
    expect(calls).toHaveLength(2);
    calls.length = 0;
    await adapter.generate(cloudReq({ sampling: "most-predictable" }));
    await adapter.generate(cloudReq({ sampling: "balanced" }));
    expect(calls).toHaveLength(1);
  });

  it("reports the mode an on-device run used, and none for the cloud", async () => {
    const adapter = createFirebaseAdapter(defaultAi, () => DEFAULT_MODELS);
    finalResponse.inferenceSource = "on_device";
    expect((await adapter.generate(dev({ sampling: "most-predictable" }))).sampling).toBe("most-predictable");
    finalResponse.inferenceSource = "in_cloud";
    expect((await adapter.generate(cloudReq({ sampling: "most-predictable" }))).sampling).toBeUndefined();
  });

  it("retries once without it when the session cannot be created with it, remembers that, and never fails the request", async () => {
    const adapter = createFirebaseAdapter(defaultAi, () => DEFAULT_MODELS);
    finalResponse.inferenceSource = "on_device";
    rejectGreedy = true;
    const first = await adapter.generate(dev({ sampling: "most-predictable" }));
    expect(first).toMatchObject({ text: "Hello world", sampling: "balanced" });
    expect(calls).toHaveLength(2);
    // Later requests do not ask again.
    await adapter.generate(dev({ sampling: "most-predictable", parts: [{ type: "text", text: "Again" }] }));
    expect(calls).toHaveLength(2);
  });

  it("an aborted request is not taken as a sign the option is unsupported", async () => {
    const adapter = createFirebaseAdapter(defaultAi, () => DEFAULT_MODELS);
    rejectGreedy = true;
    const controller = new AbortController();
    controller.abort();
    await expect(adapter.generate(dev({ sampling: "most-predictable", signal: controller.signal }))).rejects.toThrow();
    rejectGreedy = false;
    await adapter.generate(dev({ sampling: "most-predictable" }));
    expect(calls.at(-1)!.params.onDeviceParams.createOptions.samplingMode).toBe("most-predictable");
  });
});

describe("text to speech", () => {
  const speechReq = (voices: { speaker?: string; voice: string }[]) => ({ mode: "ONLY_IN_CLOUD" as const, modelClass: "tts" as const, parts: [{ type: "text" as const, text: "Say this." }], speech: { voices } });

  it("asks the speech model for audio with one voice, and returns the audio it made", async () => {
    finalResponse = { candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/wav", data: "UklGRg==" } }] } }], usageMetadata: { promptTokenCount: 4, candidatesTokenCount: 90, totalTokenCount: 94 } };
    const adapter = createFirebaseAdapter(defaultAi, () => DEFAULT_MODELS);
    const result = await adapter.generate(speechReq([{ voice: "Kore" }]));
    expect(result).toMatchObject({ text: "", source: "cloud", audio: { mimeType: "audio/wav", base64: "UklGRg==" }, outTokens: 90 });
    expect(calls[0]!.params.inCloudParams).toMatchObject({
      model: "gemini-3.8-flash-tts",
      generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: "Kore" } } } },
    });
    expect(adapter.routes().tts).toEqual({ project: "default", model: "gemini-3.8-flash-tts" });
  });

  it("sets up two named speakers for a discussion, and takes the model name from the settings", async () => {
    finalResponse = { candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/l16;rate=24000", data: "AAA=" } }] } }] };
    const adapter = createFirebaseAdapter(defaultAi, () => ({ ...DEFAULT_MODELS, tts: "some-other-tts" }));
    await adapter.generate(speechReq([{ speaker: "Teacher A", voice: "Kore" }, { speaker: "Teacher B", voice: "Puck" }]));
    const config = calls[0]!.params.inCloudParams;
    expect(config.model).toBe("some-other-tts");
    expect(config.generationConfig.speechConfig.multiSpeakerVoiceConfig.speakerVoiceConfigs).toEqual([
      { speaker: "Teacher A", voiceConfig: { prebuiltVoiceConfig: { voiceName: "Kore" } } },
      { speaker: "Teacher B", voiceConfig: { prebuiltVoiceConfig: { voiceName: "Puck" } } },
    ]);
  });

  it("fails when the model answers without audio, and refuses a request with no voice", async () => {
    finalResponse = { candidates: [{ content: { parts: [{ text: "I cannot." }] } }] };
    const adapter = createFirebaseAdapter(defaultAi, () => DEFAULT_MODELS);
    await expect(adapter.generate(speechReq([{ voice: "Kore" }]))).rejects.toThrow(/no audio/);
    await expect(adapter.generate(speechReq([]))).rejects.toThrow(/voice/);
  });
});

describe("grounded answers without grounding metadata (MD-392)", () => {
  it("returns the text and no sources when the model searched but sent no grounding metadata", async () => {
    streamChunks = [chunk([{ type: "text", text: "An answer with nothing behind it." }])];
    finalResponse = { candidates: [{ content: { parts: [{ text: "An answer with nothing behind it." }] } }], functionCalls: () => undefined, text: () => "An answer with nothing behind it." };
    const result = await createFirebaseAdapter(defaultAi, () => DEFAULT_MODELS).generate(cloudReq({ searchGrounding: true }));
    expect(result.text).toBe("An answer with nothing behind it.");
    expect(result.groundingSources).toBeUndefined();
    expect(result.searchEntryPoint).toBeUndefined();
  });
});

describe("URL context and empty answers (the research that came back empty with no sources and no error)", () => {
  it("sends the urlContext tool for a request that reads web pages", async () => {
    await createFirebaseAdapter(defaultAi, () => DEFAULT_MODELS).generate(cloudReq({ urlContext: true }));
    expect(calls[0]!.params.inCloudParams.tools).toEqual([{ urlContext: {} }]);
  });

  it("keeps URL-context and plain requests on different model instances", async () => {
    const adapter = createFirebaseAdapter(defaultAi, () => DEFAULT_MODELS);
    await adapter.generate(cloudReq());
    await adapter.generate(cloudReq({ urlContext: true }));
    expect(calls).toHaveLength(2);
  });

  it("fails loudly, with the finish reason, when the model returns no text at all", async () => {
    streamChunks = [chunk([], undefined)];
    finalResponse = { candidates: [{ content: { parts: [] }, finishReason: "MAX_TOKENS" }], functionCalls: () => undefined, text: () => "", usageMetadata: undefined };
    await expect(createFirebaseAdapter(defaultAi, () => DEFAULT_MODELS).generate(cloudReq({ searchGrounding: true }))).rejects.toThrow(/no answer \(MAX_TOKENS\)/);
  });
});

describe("how hard the cloud model may think", () => {
  it("sends a thinking level for a request that asks for one, and none otherwise", async () => {
    const adapter = createFirebaseAdapter(defaultAi, () => DEFAULT_MODELS);
    await adapter.generate(cloudReq({ thinking: "low", maxOutputTokens: 4096 }), () => {});
    expect((calls.at(-1)!.params as any).inCloudParams.generationConfig).toMatchObject({ maxOutputTokens: 4096, thinkingConfig: { thinkingLevel: "LOW" } });
    await adapter.generate(cloudReq(), () => {});
    expect((calls.at(-1)!.params as any).inCloudParams.generationConfig.thinkingConfig).toBeUndefined();
  });
  it("uses a different model instance for a different thinking level", async () => {
    const adapter = createFirebaseAdapter(defaultAi, () => DEFAULT_MODELS);
    calls.length = 0;
    await adapter.generate(cloudReq({ thinking: "low" }), () => {});
    await adapter.generate(cloudReq(), () => {});
    expect(calls).toHaveLength(2);
  });

  it("sends the request once more without the level when the model rejects it, and remembers", async () => {
    rejectThinking = true;
    const adapter = createFirebaseAdapter(defaultAi, () => DEFAULT_MODELS);
    calls.length = 0;
    const first = await adapter.generate(cloudReq({ thinking: "low" }), () => {});
    expect(first).toMatchObject({ text: "Hello world", thinkingDropped: true });
    expect(thinkingRejections).toBe(1);
    expect((calls[1]!.params as any).inCloudParams.generationConfig.thinkingConfig).toBeUndefined();
    // The next request for that model leaves the level out at once: no second rejected call.
    const second = await adapter.generate(cloudReq({ thinking: "low" }), () => {});
    expect(second.thinkingDropped).toBe(true);
    expect(thinkingRejections).toBe(1);
  });
  it("does not retry an unrelated failure", async () => {
    streamChunks = [];
    finalResponse = { candidates: [{ finishReason: "MAX_TOKENS", content: { parts: [] } }], functionCalls: () => undefined, text: () => "", usageMetadata: undefined };
    const adapter = createFirebaseAdapter(defaultAi, () => DEFAULT_MODELS);
    calls.length = 0;
    await expect(adapter.generate(cloudReq({ thinking: "low" }), () => {})).rejects.toThrow(/MAX_TOKENS/);
    expect(calls).toHaveLength(1);
  });

  it("labels every line of a two-voice script with its speaker (the voice model refuses unlabelled multi-speaker text)", async () => {
    finalResponse = { candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/wav", data: "AAAA" } }] } }], usageMetadata: undefined };
    const adapter = createFirebaseAdapter(defaultAi, () => DEFAULT_MODELS);
    await adapter.generate(
      {
        mode: "ONLY_IN_CLOUD",
        modelClass: "tts",
        parts: [{ type: "text", text: "Teacher A: Hello there.\nTeacher B: Hi! Nice to meet you.\nStill Teacher B talking." }],
        speech: { voices: [{ speaker: "Teacher A", voice: "Kore" }, { speaker: "Teacher B", voice: "Puck" }] },
      } as any,
      () => {},
    );
    expect(lastRequest).toEqual([
      { text: "Hello there.", speech_metadata: { speaker: "Teacher A" } },
      { text: "Hi! Nice to meet you. Still Teacher B talking.", speech_metadata: { speaker: "Teacher B" } },
    ]);
  });
  it("sends a narration as it is", async () => {
    finalResponse = { candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/wav", data: "AAAA" } }] } }], usageMetadata: undefined };
    const adapter = createFirebaseAdapter(defaultAi, () => DEFAULT_MODELS);
    await adapter.generate({ mode: "ONLY_IN_CLOUD", modelClass: "tts", parts: [{ type: "text", text: "Just words." }], speech: { voices: [{ voice: "Kore" }] } } as any, () => {});
    expect(JSON.stringify(lastRequest)).not.toContain("speech_metadata");
  });
  it("does not drop text that comes before the first speaker label: the request goes as it came", async () => {
    finalResponse = { candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/wav", data: "AAAA" } }] } }], usageMetadata: undefined };
    const adapter = createFirebaseAdapter(defaultAi, () => DEFAULT_MODELS);
    const text = "An intro line.\nTeacher A: Hello.\nTeacher B:";
    await adapter.generate({ mode: "ONLY_IN_CLOUD", modelClass: "tts", parts: [{ type: "text", text }], speech: { voices: [{ speaker: "Teacher A", voice: "Kore" }, { speaker: "Teacher B", voice: "Puck" }] } } as any, () => {});
    expect(JSON.stringify(lastRequest)).toContain("An intro line.");
    expect(JSON.stringify(lastRequest)).not.toContain("speech_metadata");
  });
  it("leaves out a label with no words after it", async () => {
    finalResponse = { candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/wav", data: "AAAA" } }] } }], usageMetadata: undefined };
    const adapter = createFirebaseAdapter(defaultAi, () => DEFAULT_MODELS);
    await adapter.generate({ mode: "ONLY_IN_CLOUD", modelClass: "tts", parts: [{ type: "text", text: "Teacher A: Hello.\nTeacher B:" }], speech: { voices: [{ speaker: "Teacher A", voice: "Kore" }, { speaker: "Teacher B", voice: "Puck" }] } } as any, () => {});
    expect(lastRequest).toEqual([{ text: "Hello.", speech_metadata: { speaker: "Teacher A" } }]);
  });
});
