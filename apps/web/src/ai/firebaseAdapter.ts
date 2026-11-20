import {
  getGenerativeModel,
  InferenceMode as FirebaseMode,
  InferenceSource,
  type AI,
  type GenerativeModel,
  type Part as FirebasePart,
  type Schema,
} from "firebase/ai";
import type { GenerateRequest, GenerateResult, InferenceMode, ModelAdapter, ModelClass, Part as KernelPart } from "@learning-os/kernel";

/** Cloud model per class. Bundled defaults; Remote Config overrides them without a release. */
export interface ModelNames {
  cloudFast: string;
  cloudSmart: string;
  cloudTools: string;
  /** The deepest model, for hard problems and deep pack builds. Required for that tier: there is no silent fallback to another model. */
  cloudDeep?: string;
}

export const DEFAULT_MODELS: ModelNames = {
  cloudFast: "gemini-3.5-flash-lite",
  cloudSmart: "gemini-4-hydrogen",
  cloudTools: "gemini-4-hydrogen",
};

const MODE: Record<InferenceMode, (typeof FirebaseMode)[keyof typeof FirebaseMode]> = {
  PREFER_ON_DEVICE: FirebaseMode.PREFER_ON_DEVICE,
  ONLY_ON_DEVICE: FirebaseMode.ONLY_ON_DEVICE,
  PREFER_IN_CLOUD: FirebaseMode.PREFER_IN_CLOUD,
  ONLY_IN_CLOUD: FirebaseMode.ONLY_IN_CLOUD,
};

/** Chrome's on-device model only writes these languages; anything else must go to the cloud. */
export const ON_DEVICE_OUTPUT_LANGUAGES = ["de", "en", "es", "fr", "ja"] as const;

function cloudModelFor(modelClass: ModelClass, names: ModelNames): string {
  if (modelClass === "cloudDeep") {
    if (!names.cloudDeep) throw new Error("The deep model (cloudDeep) is not configured.");
    return names.cloudDeep;
  }
  return modelClass === "cloudSmart" ? names.cloudSmart : modelClass === "cloudTools" ? names.cloudTools : names.cloudFast;
}

/** One Kernel part as an SDK part. Every part kind the Kernel can carry has a mapping, so none is silently lost. */
function toFirebasePart(part: KernelPart): FirebasePart {
  switch (part.type) {
    case "text":
      return { type: "text", text: part.text };
    case "image":
    case "file":
      return { type: "inlineData", inlineData: { mimeType: part.mimeType, data: part.base64 } };
    case "functionCall":
      return { type: "functionCall", functionCall: { name: part.name, args: part.args, ...(part.id ? { id: part.id } : {}) } };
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

export interface FirebaseAdapter extends ModelAdapter {
  /** Start or resume the on-device model download. Must be called from a user gesture. */
  prepareDevice(onProgress: (fraction: number) => void): Promise<void>;
}

/** The single place where Firebase AI Logic is called. Everything else goes through the Kernel. */
export function createFirebaseAdapter(ai: AI, models: () => ModelNames, outputLanguage = "en"): FirebaseAdapter {
  function build(req: Pick<GenerateRequest, "mode" | "modelClass" | "schema" | "maxOutputTokens">, hasImage: boolean): GenerativeModel {
    const schema = req.schema as Schema | undefined;
    return getGenerativeModel(ai, {
      mode: MODE[req.mode],
      inCloudParams: {
        model: cloudModelFor(req.modelClass, models()),
        generationConfig: {
          ...(req.maxOutputTokens ? { maxOutputTokens: req.maxOutputTokens } : {}),
          ...(schema ? { responseMimeType: "application/json", responseSchema: schema } : {}),
        },
      },
      onDeviceParams: {
        createOptions: {
          expectedInputs: hasImage ? [{ type: "text" }, { type: "image" }] : [{ type: "text" }],
          expectedOutputs: [{ type: "text", languages: [outputLanguage] }],
        },
        ...(schema ? { promptOptions: { responseConstraint: schema as unknown as object } } : {}),
      },
    });
  }

  return {
    async generate(req, onChunk): Promise<GenerateResult> {
      // Not wired yet. Failing loudly beats quietly dropping them: an agent without its tools or a check without
      // code execution would look like it worked.
      if (req.history?.length || req.functions?.length || req.codeExecution || req.searchGrounding) {
        throw new Error("This adapter does not support history, function calling, code execution or search grounding yet.");
      }
      const hasImage = req.parts.some((p) => p.type === "image");
      const model = build(req, hasImage);
      const { stream, response } = await model.generateContentStream(toFirebaseParts(req), { signal: req.signal });
      let text = "";
      for await (const chunk of stream) {
        const piece = chunk.text();
        if (!piece) continue;
        text += piece;
        onChunk?.(piece);
      }
      const final = await response;
      return {
        text: text || final.text(),
        source: final.inferenceSource === InferenceSource.ON_DEVICE ? "device" : "cloud",
        inTokens: final.usageMetadata?.promptTokenCount,
        outTokens: final.usageMetadata?.candidatesTokenCount,
      };
    },

    async prepareDevice(onProgress) {
      const model = build({ mode: "ONLY_ON_DEVICE", modelClass: "device" }, false);
      await model.initializeDeviceModel(onProgress);
    },
  };
}
