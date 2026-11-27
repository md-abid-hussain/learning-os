import {
  getGenerativeModel,
  InferenceMode as FirebaseMode,
  InferenceSource,
  Schema,
  ThinkingLevel,
  type AI,
  type Content,
  type FunctionDeclaration,
  type GenerativeModel,
  type Part as FirebasePart,
  type Tool,
  type UsageMetadata,
} from "firebase/ai";
import type {
  CodeExecutionResult,
  GenerateRequest,
  GenerateResult,
  GroundingSource,
  GroundingSupport,
  InferenceMode,
  ModelAdapter,
  ModelClass,
  Part as KernelPart,
  SamplingMode,
} from "@learning-os/kernel";

/** Cloud model per class. Bundled defaults; Remote Config overrides them without a release. */
export interface ModelNames {
  cloudFast: string;
  cloudSmart: string;
  cloudTools: string;
  /** The deepest model, for hard problems and deep pack builds. Used only when the credits project is available. */
  cloudDeep?: string;
  /** The text-to-speech model for audio lessons. */
  tts?: string;
}

export const DEFAULT_MODELS: ModelNames = {
  tts: "gemini-3.8-flash-tts",
  cloudFast: "gemini-3.5-flash-lite",
  cloudSmart: "gemini-4-hydrogen",
  cloudTools: "gemini-4-hydrogen",
  cloudDeep: "gemini-4-argon",
};

/** Which Firebase project a model class is served from. `credits` is the temporary project with the paid models. */
export type ProjectLabel = "default" | "credits";

export interface ModelRoute {
  project: ProjectLabel;
  model: string;
  /** Set when the class could not be served as asked: the deep tier then runs on the smart model, and says so. */
  fallbackFrom?: ModelClass;
}

/**
 * Which project and model serve a class. `cloudDeep` needs the credits project; without it, it runs on the smart model on
 * the default project and the route says so, so the deep tier is never a hard failure and never a silent substitution.
 */
export function modelRoute(modelClass: ModelClass, names: ModelNames, hasCreditsProject: boolean, routeAllToCredits = false): ModelRoute {
  // Development only (`VITE_QUOTA_ROUTE_ALL`): every cloud class runs on the credits project, with the same model names.
  const project: ProjectLabel = routeAllToCredits && hasCreditsProject ? "credits" : "default";
  if (modelClass === "tts") return { project, model: names.tts ?? DEFAULT_MODELS.tts! };
  if (modelClass === "cloudDeep") {
    return hasCreditsProject && names.cloudDeep
      ? { project: "credits", model: names.cloudDeep }
      : { project: "default", model: names.cloudSmart, fallbackFrom: "cloudDeep" };
  }
  const model = modelClass === "cloudSmart" ? names.cloudSmart : modelClass === "cloudTools" ? names.cloudTools : names.cloudFast;
  return { project, model };
}

const MODE: Record<InferenceMode, (typeof FirebaseMode)[keyof typeof FirebaseMode]> = {
  PREFER_ON_DEVICE: FirebaseMode.PREFER_ON_DEVICE,
  ONLY_ON_DEVICE: FirebaseMode.ONLY_ON_DEVICE,
  PREFER_IN_CLOUD: FirebaseMode.PREFER_IN_CLOUD,
  ONLY_IN_CLOUD: FirebaseMode.ONLY_IN_CLOUD,
};

/** Chrome's on-device model only writes these languages; anything else must go to the cloud. */
export const ON_DEVICE_OUTPUT_LANGUAGES = ["de", "en", "es", "fr", "ja"] as const;

/** One Kernel part as an SDK part. Every part kind the Kernel can carry has a mapping, so none is silently lost. */
function toFirebasePart(part: KernelPart): FirebasePart {
  switch (part.type) {
    case "text":
      return { type: "text", text: part.text };
    case "image":
    case "file":
      return { type: "inlineData", inlineData: { mimeType: part.mimeType, data: part.base64 } };
    case "functionCall":
      // The signature sits on the part, next to the call, exactly where the model issued it.
      return {
        type: "functionCall",
        functionCall: { name: part.name, args: part.args, ...(part.id ? { id: part.id } : {}) },
        ...(part.thoughtSignature ? { thoughtSignature: part.thoughtSignature } : {}),
      } as FirebasePart;
    case "functionResponse":
      return { type: "functionResponse", functionResponse: { name: part.name, response: part.response, ...(part.id ? { id: part.id } : {}) } };
  }
}

function toFirebaseParts(req: GenerateRequest): FirebasePart[] {
  const parts: FirebasePart[] = [];
  // The system text travels in the prompt so on-device and cloud runs see the same instructions.
  if (req.system) parts.push({ type: "text", text: req.system });
  for (const part of req.parts) parts.push(toFirebasePart(part));
  return parts;
}

/** The tools a request asks for. Cloud only: the hybrid SDK does not run tools on the device. */
function toolsFor(req: Pick<GenerateRequest, "functions" | "codeExecution" | "searchGrounding" | "urlContext">): Tool[] {
  const tools: Tool[] = [];
  if (req.functions?.length) {
    tools.push({
      // `parametersJsonSchema` takes standard JSON Schema (what Zod produces: additionalProperties, anyOf, $ref, ...).
      // `parameters` is the narrower OpenAPI subset and rejects those. The SDK's types (3.1) predate the field, but it
      // forwards the declaration to the API unchanged, so it is added by cast.
      functionDeclarations: req.functions.map(
        (f) => ({ name: f.name, description: f.description, parametersJsonSchema: f.parameters }) as unknown as FunctionDeclaration,
      ),
    });
  }
  if (req.codeExecution) tools.push({ codeExecution: {} });
  if (req.searchGrounding) tools.push({ googleSearch: {} });
  // URL context: the model reads the addresses in the prompt. (Until this was added, a `web.fetch` task sent no tool and the model answered from memory.)
  if (req.urlContext) tools.push({ urlContext: {} });
  return tools;
}

const usesCloudOnlyFeatures = (req: GenerateRequest) =>
  Boolean(req.history?.length || req.functions?.length || req.codeExecution || req.searchGrounding || req.urlContext);

const OUTCOME: Record<string, CodeExecutionResult["outcome"]> = {
  OUTCOME_OK: "ok",
  OUTCOME_DEADLINE_EXCEEDED: "timeout",
};

/** Pair each piece of code the model wrote with the result the sandbox returned. */
function codeExecutionsOf(parts: readonly unknown[] | undefined): CodeExecutionResult[] {
  const runs: CodeExecutionResult[] = [];
  let code = "";
  for (const part of parts ?? []) {
    const p = part as { executableCode?: { code?: string }; codeExecutionResult?: { output?: string; outcome?: string } };
    if (p.executableCode) code = p.executableCode.code ?? "";
    if (p.codeExecutionResult) {
      runs.push({ code, output: p.codeExecutionResult.output ?? "", outcome: OUTCOME[p.codeExecutionResult.outcome ?? ""] ?? "error" });
      code = "";
    }
  }
  return runs;
}

export interface FirebaseAdapter extends ModelAdapter {
  /** Start or resume the on-device model download. Must be called from a user gesture. */
  prepareDevice(onProgress: (fraction: number) => void): Promise<void>;
  /** What each cloud model class will use right now, for the dev page and the build report. */
  routes(): Record<Exclude<ModelClass, "device">, ModelRoute>;
}

export interface AdapterOptions {
  /** Language of on-device answers. */
  outputLanguage?: string;
  /** The AI instance of the credits project, when it is available (development only). It serves `cloudDeep`. */
  creditsAi?: AI;
  /** Development only: send every cloud class to the credits project, not just `cloudDeep`. */
  routeAllToCredits?: boolean;
}

/** The single place where Firebase AI Logic is called. Everything else goes through the Kernel. */
export function createFirebaseAdapter(ai: AI, models: () => ModelNames, options: AdapterOptions | string = {}): FirebaseAdapter {
  // A string is the old signature: the output language.
  const { outputLanguage = "en", creditsAi, routeAllToCredits = false } = typeof options === "string" ? { outputLanguage: options } : options;
  const routeFor = (modelClass: ModelClass, names: ModelNames = models()) => modelRoute(modelClass, names, Boolean(creditsAi), routeAllToCredits);

  /**
   * What the SDK does per call on the device (read from `@firebase/ai` 3.1, `ChromeAdapterImpl`): every request calls
   * `LanguageModel.create()` for a new single-turn session, then destroys the session it held before. The adapter holds
   * its latest session so Chrome keeps the model in memory. That adapter belongs to one `GenerativeModel`. The SDK has no
   * way to keep, clone or hand in a session; so what can be reused is the model instance, which keeps the model loaded
   * between answers. A fresh instance per request (the old behaviour) drops the held session, and the model can leave
   * memory and load again: a cold start. The cost is one thing to guard: two requests on one instance would destroy each
   * other's session, so on-device capable instances run one request at a time.
   */
  interface Entry {
    model: GenerativeModel;
    /** Tail of the requests waiting on this instance. */
    tail: Promise<unknown>;
  }
  const onDeviceCache = new Map<string, Entry>();
  /** Cloud-only instances hold no session; they are cached apart so they can never push a warm on-device instance out. */
  const cloudCache = new Map<string, Entry>();
  /** Instances that hold an on-device session. A schema is part of the key, so the cap bounds the held sessions. */
  const MAX_ENTRIES = 16;

  type BuildReq = Pick<GenerateRequest, "mode" | "modelClass" | "schema" | "maxOutputTokens" | "thinking" | "functions" | "codeExecution" | "searchGrounding" | "urlContext" | "system" | "sampling">;

  /** Everything that makes two requests need different model instances. */
  /**
   * Whether the on-device session is asked for greedy sampling. Chrome's `samplingMode` is experimental: once a session
   * could not be created with it, this page stops asking.
   */
  let samplingUnsupported = false;
  const greedy = (req: Pick<GenerateRequest, "mode" | "sampling">) => req.mode !== "ONLY_IN_CLOUD" && req.sampling === "most-predictable" && !samplingUnsupported;

  function configKey(req: BuildReq, hasImage: boolean, route: ModelRoute): string {
    // Functions are part of the config, so their declarations are too. The system text only reaches a cloud-only model's config.
    return JSON.stringify([
      req.mode,
      route.project,
      route.model,
      hasImage,
      req.maxOutputTokens ?? null,
      req.thinking ?? null,
      req.schema ?? null,
      req.functions ?? null,
      req.codeExecution ?? false,
      req.searchGrounding ?? false,
      req.urlContext ?? false,
      req.mode === "ONLY_IN_CLOUD" ? (req.system ?? null) : null,
      greedy(req),
    ]);
  }

  function entryFor(req: BuildReq, hasImage: boolean): Entry {
    const route = routeFor(req.modelClass);
    const key = configKey(req, hasImage, route);
    const cache = req.mode === "ONLY_IN_CLOUD" ? cloudCache : onDeviceCache;
    const hit = cache.get(key);
    if (hit) {
      // Most recently used goes last.
      cache.delete(key);
      cache.set(key, hit);
      return hit;
    }
    const entry: Entry = { model: build(req, hasImage, route), tail: Promise.resolve() };
    cache.set(key, entry);
    if (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value as string);
    return entry;
  }

  function build(req: BuildReq, hasImage: boolean, route: ModelRoute): GenerativeModel {
    const target = route.project === "credits" && creditsAi ? creditsAi : ai;
    const tools = toolsFor(req);
    const jsonOutput = req.schema !== undefined;
    return getGenerativeModel(target, {
      mode: MODE[req.mode],
      inCloudParams: {
        model: route.model,
        // Cloud-only requests send the system text as the system instruction; a hybrid request keeps it in the prompt
        // so that the device and the cloud see the same text.
        ...(req.mode === "ONLY_IN_CLOUD" && req.system ? { systemInstruction: req.system } : {}),
        ...(tools.length > 0 ? { tools } : {}),
        generationConfig: {
          ...(req.maxOutputTokens ? { maxOutputTokens: req.maxOutputTokens } : {}),
          // A long script written from given material needs no reasoning, and thinking counts against the output limit.
          ...(req.thinking ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
          ...(jsonOutput && req.schema instanceof Schema ? { responseMimeType: "application/json", responseSchema: req.schema } : {}),
          // A plain object is a JSON Schema (what Zod produces).
          ...(jsonOutput && !(req.schema instanceof Schema) ? { responseMimeType: "application/json", responseJsonSchema: req.schema as Record<string, unknown> } : {}),
        },
      },
      onDeviceParams: {
        createOptions: {
          expectedInputs: hasImage ? [{ type: "text" }, { type: "image" }] : [{ type: "text" }],
          expectedOutputs: [{ type: "text", languages: [outputLanguage] }],
          // Passed to `LanguageModel.create` unchanged by the SDK (ChromeAdapterImpl.createSession). The SDK's type predates it.
          ...(greedy(req) ? ({ samplingMode: "most-predictable" } as object) : {}),
        },
        ...(jsonOutput ? { promptOptions: { responseConstraint: req.schema as unknown as object } } : {}),
      },
    });
  }

  /** Run `work` after the requests already waiting on this instance. A failure never blocks the ones behind it. */
  function serialized<T>(entry: Entry, signal: AbortSignal | undefined, work: () => Promise<T>): Promise<T> {
    const result = entry.tail.then(() => {
      if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
      return work();
    });
    entry.tail = result.catch(() => {});
    return result;
  }

  /** Text to speech: one unary call to the speech model, which answers with audio (a WAV file) instead of text. */
  async function speak(req: GenerateRequest): Promise<GenerateResult> {
    if (req.mode !== "ONLY_IN_CLOUD" || !req.speech?.voices.length) throw new Error("Speech needs a cloud request with at least one voice.");
    const route = routeFor("tts");
    const { voices, languageCode } = req.speech;
    const named = (v: { speaker?: string; voice: string }) => ({ voiceConfig: { prebuiltVoiceConfig: { voiceName: v.voice } } });
    const model = getGenerativeModel(route.project === "credits" && creditsAi ? creditsAi : ai, {
      mode: MODE[req.mode],
      inCloudParams: {
        model: route.model,
        generationConfig: {
          responseModalities: ["AUDIO"],
          speechConfig:
            voices.length > 1
              ? { multiSpeakerVoiceConfig: { speakerVoiceConfigs: voices.map((v) => ({ speaker: v.speaker ?? v.voice, ...named(v) })) }, ...(languageCode ? { languageCode } : {}) }
              : { ...named(voices[0]!), ...(languageCode ? { languageCode } : {}) },
        },
      },
    });
    // The multi-speaker voice model wants every text part labelled with who speaks it (`speech_metadata.speaker`); a script with
    // "Teacher A: ..." lines in one part is refused with a 400. One part per line, the label moved into the metadata.
    const names = voices.map((v) => v.speaker ?? v.voice);
    const speakerParts = (text: string) => {
      const out: Array<{ text: string; speech_metadata: { speaker: string } }> = [];
      for (const raw of text.split(/\r?\n/)) {
        const line = raw.trim();
        const name = names.find((n) => line.startsWith(n) && /^\s*:/.test(line.slice(n.length)));
        if (name) out.push({ text: line.slice(name.length).replace(/^\s*:\s*/, ""), speech_metadata: { speaker: name } });
        else if (line && out.length) out[out.length - 1]!.text += ` ${line}`;
        // Text before the first label belongs to no speaker: send the request as it came rather than drop it.
        else if (line) return [];
      }
      return out.map((part) => ({ ...part, text: part.text.trim() })).filter((part) => part.text);
    };
    const textOf = req.parts.map((p) => (p.type === "text" ? p.text : "")).join("\n");
    const labelled = voices.length > 1 ? speakerParts(textOf) : [];
    const input = labelled.length > 0 ? (labelled as unknown as FirebasePart[]) : req.parts.map(toFirebasePart);
    const response = (await model.generateContent(input, { signal: req.signal })).response;
    const part = (response.candidates?.[0]?.content?.parts ?? []).find((p) => "inlineData" in p && p.inlineData?.data) as { inlineData: { mimeType: string; data: string } } | undefined;
    if (!part) throw new Error("The speech model returned no audio.");
    const usage = response.usageMetadata;
    return {
      text: "",
      source: "cloud",
      audio: { mimeType: part.inlineData.mimeType, base64: part.inlineData.data },
      inTokens: usage?.promptTokenCount,
      outTokens: usage?.candidatesTokenCount,
      totalTokens: usage?.totalTokenCount,
    };
  }

  /**
   * Models that rejected a thinking level (HTTP 400 "Thinking level ... not supported"): a model name from Remote Config can
   * change under a running page, and a request that asks for a level must not fail because of it. The request is sent once
   * more without the level, and later requests for that model leave it out at once.
   */
  const rejectsThinking = new Set<string>();
  const thinkingRejected = (error: unknown) => /thinking[ _]?level[^]*not supported|not supported[^]*thinking[ _]?level/i.test(error instanceof Error ? error.message : String(error));

  async function generateWithThinking(req: GenerateRequest, onChunk?: (text: string) => void): Promise<GenerateResult> {
    if (!req.thinking) return generateOnce(req, onChunk);
    const model = routeFor(req.modelClass).model;
    if (rejectsThinking.has(model)) return { ...(await generateOnce({ ...req, thinking: undefined }, onChunk)), thinkingDropped: true };
    let streamed = false;
    try {
      return await generateOnce(req, (piece) => {
        streamed = true;
        onChunk?.(piece);
      });
    } catch (error) {
      if (streamed || req.signal?.aborted || !thinkingRejected(error)) throw error;
      rejectsThinking.add(model);
      return { ...(await generateOnce({ ...req, thinking: undefined }, onChunk)), thinkingDropped: true };
    }
  }

  async function generateOnce(req: GenerateRequest, onChunk?: (text: string) => void): Promise<GenerateResult> {
      if (req.modelClass === "tts") return speak(req);
      const cloudOnly = req.mode === "ONLY_IN_CLOUD";
      // The hybrid SDK runs tools and chat history only in the cloud. A request that needs them and could run on the
      // device is a Kernel bug, so fail loudly rather than quietly leave the tools out.
      if (usesCloudOnlyFeatures(req) && !cloudOnly) {
        throw new Error("History, function calling, code execution and search grounding need ONLY_IN_CLOUD.");
      }
      const hasImage = req.parts.some((p) => p.type === "image");
      let emitted = false;
      const attempt = (sampling: GenerateRequest["sampling"]) => {
        const current = { ...req, sampling };
        const entry = entryFor(current, hasImage);
        const used = greedy(current) ? "most-predictable" : "balanced";
        // Cloud-only instances hold no session, so they run at once. Anything that can run on the device waits its turn.
        return cloudOnly ? run(entry.model, used) : serialized(entry, req.signal, () => run(entry.model, used));
      };
      if (!greedy(req)) return attempt(req.sampling);
      try {
        return await attempt(req.sampling);
      } catch (error) {
        // Greedy sampling is experimental. If the request failed before any text came out, try once without it; if that
        // works, the option was the problem, so this page stops asking. A request never fails because of it.
        if (emitted || req.signal?.aborted) throw error;
        const result = await attempt("balanced");
        samplingUnsupported = true;
        return result;
      }

      async function run(model: GenerativeModel, used: SamplingMode): Promise<GenerateResult> {
      let request: Parameters<GenerativeModel["generateContentStream"]>[0];
      if (cloudOnly) {
        const contents: Content[] = [
          ...(req.history ?? []).map((turn) => ({ role: turn.role, parts: turn.parts.map(toFirebasePart) })),
          { role: "user", parts: req.parts.map(toFirebasePart) },
        ];
        request = { contents };
      } else {
        request = toFirebaseParts(req);
      }

      const { stream, response } = await model.generateContentStream(request, { signal: req.signal });
      // If the stream throws part-way, nobody awaits `response`, and its rejection would be reported as unhandled.
      response.catch(() => {});
      let text = "";
      // The SDK does not copy usage into the aggregated response of a streamed call; the last chunk that has it does.
      let usage: UsageMetadata | undefined;
      for await (const chunk of stream) {
        if (chunk.usageMetadata) usage = chunk.usageMetadata;
        const piece = chunk.text();
        if (!piece) continue;
        text += piece;
        emitted = true;
        onChunk?.(piece);
      }
      const final = await response;
      usage ??= final.usageMetadata;
      const parts = final.candidates?.[0]?.content?.parts;
      // Read the calls from the raw parts, not `functionCalls()`, which drops the signature that sits on the part.
      const calls = (parts ?? []).flatMap((part) => {
        const p = part as { functionCall?: { name: string; args?: unknown; id?: string }; thoughtSignature?: string };
        return p.functionCall
          ? [{ name: p.functionCall.name, args: (p.functionCall.args ?? {}) as Record<string, unknown>, ...(p.functionCall.id ? { id: p.functionCall.id } : {}), ...(p.thoughtSignature ? { thoughtSignature: p.thoughtSignature } : {}) }]
          : [];
      });
      const grounding = final.candidates?.[0]?.groundingMetadata;
      const sources: GroundingSource[] = [];
      // A support points at the chunk's place in the SDK's list; a chunk with no web address is dropped from ours, so places shift.
      const placeOf = new Map<number, number>();
      (grounding?.groundingChunks ?? []).forEach((chunk, at) => {
        if (!chunk.web?.uri) return;
        placeOf.set(at, sources.length);
        sources.push({ uri: chunk.web.uri, ...(chunk.web.title ? { title: chunk.web.title } : {}) });
      });
      const supports: GroundingSupport[] = (grounding?.groundingSupports ?? []).flatMap((support) => {
        const mapped = (support.groundingChunkIndices ?? []).flatMap((at) => (placeOf.has(at) ? [placeOf.get(at)!] : []));
        return typeof support.segment?.endIndex === "number" && mapped.length ? [{ end: support.segment.endIndex, sources: mapped }] : [];
      });
      const executions = codeExecutionsOf(parts);
      // An empty answer is a failure the learner must hear about, not a blank result with no error. The usual cause is the
      // output limit being used up by the model's own thinking before any text came out (finish reason MAX_TOKENS).
      if (!text && calls.length === 0 && executions.length === 0 && !final.text()) {
        const reason = final.candidates?.[0]?.finishReason;
        throw new Error(`The model returned no answer${reason ? ` (${String(reason)})` : ""}.`);
      }
      return {
        text: text || (calls.length ? "" : final.text()),
        source: final.inferenceSource === InferenceSource.ON_DEVICE ? "device" : "cloud",
        ...(final.inferenceSource === InferenceSource.ON_DEVICE ? { sampling: used } : {}),
        inTokens: usage?.promptTokenCount,
        outTokens: usage?.candidatesTokenCount,
        thoughtTokens: usage?.thoughtsTokenCount,
        totalTokens: usage?.totalTokenCount,
        ...(calls.length ? { functionCalls: calls } : {}),
        ...(sources.length ? { groundingSources: sources } : {}),
        ...(sources.length && supports.length ? { groundingSupports: supports } : {}),
        ...(grounding?.searchEntryPoint?.renderedContent ? { searchEntryPoint: grounding.searchEntryPoint.renderedContent } : {}),
        ...(executions.length ? { codeExecutions: executions } : {}),
      };
      }
  }

  return {
    generate: generateWithThinking,

    async prepareDevice(onProgress) {
      await entryFor({ mode: "ONLY_ON_DEVICE", modelClass: "device" }, false).model.initializeDeviceModel(onProgress);
    },

    routes() {
      const names = models();
      return {
        cloudFast: routeFor("cloudFast", names),
        cloudSmart: routeFor("cloudSmart", names),
        cloudTools: routeFor("cloudTools", names),
        cloudDeep: routeFor("cloudDeep", names),
        tts: routeFor("tts", names),
      };
    },
  };
}
